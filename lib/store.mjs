import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { canonicalArtifact, ensure, RequestError } from './contracts.mjs';
import { verifyEvidence } from './verifiers.mjs';

export { RequestError } from './contracts.mjs';

export const users = Object.freeze({
  maya: { id: 'maya', name: 'Maya Chen' },
  jules: { id: 'jules', name: 'Jules Rivera' },
});

const inviteLifetime = 30 * 60 * 1000;
const claimLifetime = 2 * 60 * 60 * 1000;
const receiptLifetime = 7 * 24 * 60 * 60 * 1000;

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function openStore(path, seed, { hiddenSwarmIds = [] } = {}) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  const seedSwarms = Array.isArray(seed) ? seed : seed ? [seed] : [];
  const seedIds = new Set(seedSwarms.map(swarm => swarm.id));
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS swarms (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      idea TEXT NOT NULL,
      goal TEXT NOT NULL,
      inputs TEXT NOT NULL,
      criteria TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('idea', 'active')),
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      swarm_id TEXT NOT NULL REFERENCES swarms(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      criteria TEXT NOT NULL,
      position INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'claimed', 'in_review', 'accepted')),
      claim_invite_id TEXT REFERENCES invitations(id),
      UNIQUE (swarm_id, position)
    );
    CREATE TABLE IF NOT EXISTS votes (
      swarm_id TEXT NOT NULL REFERENCES swarms(id),
      user_id TEXT NOT NULL,
      PRIMARY KEY (swarm_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS invitations (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      task_id TEXT NOT NULL REFERENCES tasks(id),
      user_id TEXT NOT NULL,
      agent TEXT NOT NULL,
      budget TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      claim_expires_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id),
      invite_id TEXT UNIQUE REFERENCES invitations(id),
      contributor_id TEXT NOT NULL,
      agent TEXT NOT NULL,
      summary TEXT NOT NULL,
      evidence TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'changes_requested')),
      created_at TEXT NOT NULL,
      reviewed_at TEXT,
      review_note TEXT
    );
    CREATE INDEX IF NOT EXISTS submissions_task_id ON submissions(task_id);
    CREATE TABLE IF NOT EXISTS activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      swarm_id TEXT NOT NULL REFERENCES swarms(id),
      task_id TEXT NOT NULL REFERENCES tasks(id),
      kind TEXT NOT NULL CHECK (kind IN ('claim', 'submit', 'review', 'reopen')),
      occurred_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS task_contracts (
      task_id TEXT PRIMARY KEY REFERENCES tasks(id),
      revision INTEGER NOT NULL,
      source_json TEXT,
      verifier_json TEXT
    );
    CREATE TABLE IF NOT EXISTS task_supersessions (
      task_id TEXT PRIMARY KEY REFERENCES tasks(id),
      successor_id TEXT NOT NULL UNIQUE REFERENCES tasks(id)
    );
    CREATE TABLE IF NOT EXISTS submission_artifacts (
      submission_id TEXT PRIMARY KEY REFERENCES submissions(id),
      artifact_json TEXT,
      verification_json TEXT
    );
    CREATE TABLE IF NOT EXISTS released_invitations (
      invitation_id TEXT PRIMARY KEY REFERENCES invitations(id),
      reason TEXT NOT NULL,
      released_at TEXT NOT NULL
    );

    CREATE TEMP TABLE hidden_swarms (id TEXT PRIMARY KEY);
  `);

  const get = (sql, ...params) => db.prepare(sql).get(...params);
  const all = (sql, ...params) => db.prepare(sql).all(...params);
  const run = (sql, ...params) => db.prepare(sql).run(...params);
  for (const id of hiddenSwarmIds) run('INSERT INTO hidden_swarms VALUES (?)', id);
  const visibleSwarm = column => `${column} NOT IN (SELECT id FROM hidden_swarms)`;

  function transaction(operation, mode = 'IMMEDIATE') {
    db.exec(`BEGIN ${mode}`);
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function insertExample(taskId, creatorId, { summary, evidence }, createdAt) {
    run(
      `INSERT INTO submissions
        (id, task_id, contributor_id, agent, summary, evidence, status, created_at, reviewed_at)
       VALUES (?, ?, ?, 'Creator’s agent', ?, ?, 'accepted', ?, ?)`,
      randomUUID(), taskId, creatorId, summary, evidence, createdAt, createdAt,
    );
    run("UPDATE tasks SET status = 'accepted' WHERE id = ?", taskId);
  }

  function insertTask(task, swarmId, position, revision) {
    run(
      'INSERT INTO tasks (id, swarm_id, title, description, criteria, position) VALUES (?, ?, ?, ?, ?, ?)',
      task.id, swarmId, task.title, task.description, task.criteria, position,
    );
    if (revision > 1 || task.source || task.verifier) {
      run('INSERT INTO task_contracts (task_id, revision, source_json, verifier_json) VALUES (?, ?, ?, ?)',
        task.id, revision, task.source ? JSON.stringify(task.source) : null, task.verifier ? JSON.stringify(task.verifier) : null);
    }
  }

  function insertSwarm(swarm) {
    run(
      `INSERT INTO swarms (id, title, idea, goal, inputs, criteria, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      swarm.id, swarm.title, swarm.idea, swarm.goal, swarm.inputs, swarm.criteria,
      swarm.status, swarm.createdBy, swarm.createdAt,
    );
    swarm.tasks.forEach((task, position) => insertTask(task, swarm.id, position, 1));
    if (swarm.example) {
      insertExample(swarm.example.taskId, swarm.createdBy, swarm.example, swarm.createdAt);
    }
  }

  if (seedSwarms.length) {
    transaction(() => {
      for (const swarm of seedSwarms) {
        if (!get('SELECT id FROM swarms WHERE id = ?', swarm.id)) insertSwarm(swarm);
      }
    });
  }

  const activityFields = 'id, swarm_id AS swarmId, task_id AS taskId, kind, occurred_at AS occurredAt';

  function recordActivity(taskId, kind, occurredAt) {
    run(
      `INSERT INTO activity (swarm_id, task_id, kind, occurred_at)
       SELECT swarm_id, id, ?, ? FROM tasks WHERE id = ?`,
      kind, occurredAt, taskId,
    );
  }

  function activityAfter(id) {
    return all(`SELECT ${activityFields} FROM activity
      WHERE id > ? AND ${visibleSwarm('swarm_id')} ORDER BY id LIMIT 100`, id);
  }

  function taskContract(row) {
    return {
      schemaVersion: 1,
      revision: row.revision ?? 1,
      ...(row.source_json && { source: JSON.parse(row.source_json) }),
      ...(row.verifier_json && { verifier: JSON.parse(row.verifier_json) }),
      ...(row.predecessor_id && { supersedes: row.predecessor_id }),
      ...(row.successor_id && { supersededBy: row.successor_id }),
    };
  }

  const taskStatus = `CASE WHEN tasks.status = 'claimed' AND invitations.claim_expires_at <= ?
    THEN 'open' ELSE tasks.status END`;
  const taskQuery = `SELECT tasks.id, tasks.title, tasks.description, tasks.criteria,
      ${taskStatus} AS status, swarms.id AS swarmId, swarms.title AS swarmTitle, swarms.goal, swarms.inputs,
      swarms.criteria AS acceptanceCriteria, swarms.created_by AS owner_id, tasks.claim_invite_id AS invitation_id, contracts.revision,
      contracts.source_json, contracts.verifier_json,
      predecessors.task_id AS predecessor_id, successors.successor_id
    FROM tasks JOIN swarms ON swarms.id = tasks.swarm_id
    LEFT JOIN invitations ON invitations.id = tasks.claim_invite_id
    LEFT JOIN task_contracts AS contracts ON contracts.task_id = tasks.id
    LEFT JOIN task_supersessions AS predecessors ON predecessors.successor_id = tasks.id
    LEFT JOIN task_supersessions AS successors ON successors.task_id = tasks.id`;

  function taskBrief(row) {
    const { owner_id, invitation_id, revision, source_json, verifier_json, predecessor_id, successor_id, ...fields } = row;
    return {
      ...fields, ...taskContract(row),
      status: successor_id ? 'superseded' : fields.status,
      owner: users[owner_id],
      isSample: seedIds.has(row.swarmId),
    };
  }

  function listSwarms({ limit, cursor }) {
    const rows = all(`SELECT id, title, goal, created_by AS ownerId FROM swarms
      WHERE status = 'active' AND id > ? AND ${visibleSwarm('id')} ORDER BY id LIMIT ?`, cursor, limit + 1);
    const swarms = rows.slice(0, limit).map(({ ownerId, ...swarm }) => ({
      ...swarm,
      owner: users[ownerId],
      isSample: seedIds.has(swarm.id),
    }));
    return { swarms, nextCursor: rows.length > limit ? swarms.at(-1).id : null };
  }

  function listTasks({ swarmId, status, limit, cursor }) {
    const rows = all(`SELECT * FROM (
        ${taskQuery} WHERE swarms.status = 'active' AND successors.successor_id IS NULL
          AND ${visibleSwarm('swarms.id')}
          AND tasks.id > ? AND (? IS NULL OR swarms.id = ?)
      ) WHERE (? IS NULL OR status = ?) ORDER BY id LIMIT ?`,
      Date.now(), cursor, swarmId, swarmId, status, status, limit + 1);
    const tasks = rows.slice(0, limit).map(taskBrief);
    return { tasks, nextCursor: rows.length > limit ? tasks.at(-1).id : null };
  }

  function getTask(id) {
    const row = get(`${taskQuery} WHERE tasks.id = ? AND swarms.status = 'active'
      AND ${visibleSwarm('swarms.id')}`, Date.now(), id);
    ensure(row, 404, 'Task not found.', 'task_not_found');
    return taskBrief(row);
  }

  function state(user) {
    return transaction(() => {
      const swarms = all(
        `SELECT swarms.*, COUNT(votes.user_id) AS votes, MAX(votes.user_id = ?) AS voted_by_me
         FROM swarms LEFT JOIN votes ON votes.swarm_id = swarms.id
         WHERE ${visibleSwarm('swarms.id')}
         GROUP BY swarms.id ORDER BY swarms.created_at DESC, swarms.id`,
        user.id,
      ).map((row) => ({
        id: row.id,
        title: row.title,
        idea: row.idea,
        goal: row.goal,
        inputs: row.inputs,
        criteria: row.criteria,
        status: row.status,
        createdBy: row.created_by,
        createdAt: row.created_at,
        isSample: seedIds.has(row.id),
        votes: row.votes,
        votedByMe: Boolean(row.voted_by_me),
        tasks: [],
        leaderboard: [],
      }));
      const swarmsById = new Map(swarms.map((swarm) => [swarm.id, swarm]));
      const tasksById = new Map();
      for (const row of all(
        `SELECT tasks.*, ${taskStatus} AS effective_status, contracts.revision,
         contracts.source_json, contracts.verifier_json, predecessors.task_id AS predecessor_id, successors.successor_id
         FROM tasks LEFT JOIN invitations ON invitations.id = tasks.claim_invite_id
         LEFT JOIN task_contracts AS contracts ON contracts.task_id = tasks.id
         LEFT JOIN task_supersessions AS predecessors ON predecessors.successor_id = tasks.id
         LEFT JOIN task_supersessions AS successors ON successors.task_id = tasks.id
         WHERE ${visibleSwarm('tasks.swarm_id')}
         ORDER BY tasks.position`,
        Date.now(),
      )) {
        const task = {
          id: row.id,
          title: row.title,
          description: row.description,
          criteria: row.criteria,
          status: row.effective_status,
          ...taskContract(row),
          submissions: [],
        };
        const swarm = swarmsById.get(row.swarm_id);
        if (task.supersededBy) (swarm.archivedTasks ??= []).push(task);
        else swarm.tasks.push(task);
        tasksById.set(task.id, task);
      }

      for (const row of all(
        `SELECT invitations.task_id, invitations.user_id, releases.reason, releases.released_at
         FROM released_invitations AS releases JOIN invitations ON invitations.id = releases.invitation_id
         JOIN tasks ON tasks.id = invitations.task_id JOIN swarms ON swarms.id = tasks.swarm_id
         WHERE (swarms.created_by = ? OR invitations.user_id = ?) AND ${visibleSwarm('swarms.id')}
         ORDER BY releases.released_at DESC, releases.rowid DESC`,
        user.id, user.id,
      )) {
        const task = tasksById.get(row.task_id);
        task.lastRelease ??= {
          reason: row.reason, releasedAt: row.released_at, contributor: users[row.user_id].name,
        };
      }

      for (const row of all(
        `SELECT submissions.*, submission_artifacts.artifact_json, submission_artifacts.verification_json FROM submissions
         JOIN tasks ON tasks.id = submissions.task_id
         JOIN swarms ON swarms.id = tasks.swarm_id
         LEFT JOIN submission_artifacts ON submission_artifacts.submission_id = submissions.id
         WHERE (submissions.status = 'accepted' OR submissions.contributor_id = ? OR swarms.created_by = ?)
           AND ${visibleSwarm('swarms.id')}
         ORDER BY submissions.created_at DESC, submissions.id`,
        user.id, user.id,
      )) {
        const submission = {
          id: row.id,
          contributorId: row.contributor_id,
          contributor: users[row.contributor_id].name,
          agent: row.agent,
          summary: row.summary,
          evidence: row.evidence,
          status: row.status,
          createdAt: row.created_at,
          reviewedAt: row.reviewed_at,
          isExample: row.invite_id === null,
        };
        if (row.review_note) submission.reviewNote = row.review_note;
        if (row.verification_json) submission.verification = JSON.parse(row.verification_json);
        if (row.artifact_json) submission.artifact = JSON.parse(row.artifact_json);
        tasksById.get(row.task_id).submissions.push(submission);
      }

      for (const row of all(`
        SELECT tasks.swarm_id, submissions.contributor_id, COUNT(*) AS accepted_count
        FROM submissions JOIN tasks ON tasks.id = submissions.task_id
        WHERE submissions.status = 'accepted' AND submissions.invite_id IS NOT NULL
          AND ${visibleSwarm('tasks.swarm_id')}
        GROUP BY tasks.swarm_id, submissions.contributor_id
        ORDER BY accepted_count DESC, submissions.contributor_id
      `)) {
        swarmsById.get(row.swarm_id).leaderboard.push({
          contributorId: row.contributor_id,
          contributor: users[row.contributor_id].name,
          acceptedCount: row.accepted_count,
        });
      }
      const activity = all(`SELECT ${activityFields} FROM activity
        WHERE ${visibleSwarm('swarm_id')} ORDER BY id DESC LIMIT 50`);
      return { user, users: Object.values(users), swarms, activity };
    }, 'DEFERRED');
  }

  function create(brief, user) {
    const id = randomUUID();
    const tasks = brief.tasks.map((task) => ({ ...task, id: randomUUID() }));
    transaction(() => insertSwarm({
      ...brief,
      id,
      tasks,
      example: brief.exampleResult && { ...brief.exampleResult, taskId: tasks[0].id },
      createdBy: user.id,
      createdAt: new Date().toISOString(),
    }));
    return { id };
  }

  function vote(id, user, desired) {
    return transaction(() => {
      ensure(get(`SELECT id FROM swarms WHERE id = ? AND ${visibleSwarm('id')}`, id), 404, 'Swarm not found.');
      const voted = desired ?? !get('SELECT 1 FROM votes WHERE swarm_id = ? AND user_id = ?', id, user.id);
      if (voted) {
        run('INSERT INTO votes (swarm_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING', id, user.id);
      } else {
        run('DELETE FROM votes WHERE swarm_id = ? AND user_id = ?', id, user.id);
      }
      const { count } = get('SELECT COUNT(*) AS count FROM votes WHERE swarm_id = ?', id);
      return { votes: count, votedByMe: voted };
    });
  }

  function activate(id, user) {
    const swarm = get(`SELECT created_by FROM swarms WHERE id = ? AND ${visibleSwarm('id')}`, id);
    ensure(swarm, 404, 'Swarm not found.');
    ensure(swarm.created_by === user.id, 403, 'Only the creator can activate this swarm.');
    run("UPDATE swarms SET status = 'active' WHERE id = ?", id);
    return { id, status: 'active' };
  }

  function reviseTask(taskId, draft, user) {
    return transaction(() => {
      const now = Date.now();
      const current = get(
        `SELECT tasks.position, tasks.swarm_id, swarms.created_by, swarms.status AS swarm_status
         FROM tasks JOIN swarms ON swarms.id = tasks.swarm_id
         WHERE tasks.id = ? AND ${visibleSwarm('swarms.id')}`, taskId,
      );
      ensure(current, 404, 'Task not found.', 'task_not_found');
      ensure(current.created_by === user.id, 403, 'Only the creator can revise this task.', 'forbidden');
      ensure(current.swarm_status === 'active', 409, 'Activate the swarm before revising a task.', 'task_unavailable');

      releaseExpiredClaim(taskId, now);
      const record = get(`${taskQuery} WHERE tasks.id = ?`, now, taskId);
      ensure(!record.successor_id, 409, 'This task revision was already replaced.', 'task_superseded');
      ensure(record.status === 'open', 409, 'An open task is required to create a revision.', 'task_unavailable');

      const { position: archivePosition } = get('SELECT MAX(position) + 1 AS position FROM tasks WHERE swarm_id = ?', current.swarm_id);
      run('UPDATE tasks SET position = ? WHERE id = ?', archivePosition, taskId);
      const replacement = { ...draft, id: randomUUID() };
      insertTask(replacement, current.swarm_id, current.position, (record.revision ?? 1) + 1);
      run('INSERT INTO task_supersessions (task_id, successor_id) VALUES (?, ?)', taskId, replacement.id);
      return getTask(replacement.id);
    });
  }

  function releaseExpiredClaim(taskId, now) {
    run(
      `UPDATE tasks SET status = 'open', claim_invite_id = NULL
       WHERE id = ? AND status = 'claimed' AND claim_invite_id IN (
         SELECT id FROM invitations WHERE claim_expires_at <= ?
       )`,
      taskId, now,
    );
  }

  function invite(taskId, user, { agent, budget }) {
    return transaction(() => {
      const now = Date.now();
      releaseExpiredClaim(taskId, now);
      const task = get(
        `SELECT tasks.status, swarms.status AS swarm_status, task_supersessions.successor_id
         FROM tasks JOIN swarms ON swarms.id = tasks.swarm_id
         LEFT JOIN task_supersessions ON task_supersessions.task_id = tasks.id
         WHERE tasks.id = ? AND ${visibleSwarm('swarms.id')}`,
        taskId,
      );
      ensure(task, 404, 'Task not found.');
      ensure(!task.successor_id, 409, 'This task revision was already replaced.');
      ensure(task.swarm_status === 'active', 409, 'Activate this swarm before inviting an agent.');
      ensure(task.status === 'open', 409, 'This task is no longer open.');
      const token = randomBytes(32).toString('base64url');
      const expiresAt = now + inviteLifetime;
      run(
        `INSERT INTO invitations (id, token_hash, task_id, user_id, agent, budget, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        randomUUID(), digest(token), taskId, user.id, agent, budget, expiresAt,
      );
      return { token, expiresAt: new Date(expiresAt).toISOString() };
    });
  }

  function ensureActiveInvitation(invitation, now) {
    ensure(
      (invitation.claim_expires_at ?? invitation.expires_at) > now,
      401, 'Agent token expired. Ask the volunteer to create a new invitation.',
    );
  }

  function findInvitation(token, now, expectedTaskId) {
    const invitation = get(`SELECT invitations.* FROM invitations JOIN tasks ON tasks.id = invitations.task_id
      WHERE token_hash = ? AND ${visibleSwarm('tasks.swarm_id')}`, digest(token));
    ensure(invitation, 401, 'Invalid agent token.', 'invalid_token');
    ensureTaskScope(invitation, expectedTaskId);
    ensureActiveInvitation(invitation, now);
    return invitation;
  }

  function ensureTaskScope(invitation, expectedTaskId) {
    ensure(expectedTaskId === undefined || invitation.task_id === expectedTaskId,
      403, 'This token is scoped to a different task.', 'wrong_task');
  }

  function ensureNotReleased(invitation) {
    ensure(!get('SELECT 1 FROM released_invitations WHERE invitation_id = ?', invitation.id),
      409, 'This task lease has been released. Create a new invitation.', 'lease_released');
  }

  function formatReceipt(row) {
    const result = { submissionId: row.submissionId, status: row.status };
    if (row.review_note) result.reviewNote = row.review_note;
    if (row.verification_json) result.verification = JSON.parse(row.verification_json);
    return result;
  }

  function submissionStatus(token, expectedTaskId) {
    const now = Date.now();
    const receipt = get(
      `SELECT invitations.task_id, invitations.expires_at, invitations.claim_expires_at,
         submissions.id AS submissionId, submissions.status, submissions.created_at, submissions.review_note,
         submission_artifacts.verification_json
       FROM invitations JOIN tasks ON tasks.id = invitations.task_id
       LEFT JOIN submissions ON submissions.invite_id = invitations.id
       LEFT JOIN submission_artifacts ON submission_artifacts.submission_id = submissions.id
       WHERE invitations.token_hash = ? AND ${visibleSwarm('tasks.swarm_id')}`, digest(token),
    );
    ensure(receipt, 401, 'Invalid agent token.', 'invalid_token');
    ensureTaskScope(receipt, expectedTaskId);
    if (!receipt.submissionId) {
      ensureActiveInvitation(receipt, now);
      throw new RequestError(404, 'No submission for this token yet.', 'submission_not_found');
    }
    ensure(Date.parse(receipt.created_at) + receiptLifetime > now, 401, 'Submission receipt expired.', 'receipt_expired');
    return formatReceipt(receipt);
  }

  function claim(token, expectedTaskId) {
    return transaction(() => {
      const now = Date.now();
      const invitation = findInvitation(token, now, expectedTaskId);
      ensureNotReleased(invitation);
      releaseExpiredClaim(invitation.task_id, now);
      const record = get(`${taskQuery} WHERE tasks.id = ?`, now, invitation.task_id);
      ensure(!record.successor_id || invitation.claim_expires_at, 409, 'This task revision was replaced. Request a fresh invitation.', 'task_superseded');
      const leaseEnd = invitation.claim_expires_at ?? now + claimLifetime;

      if (!invitation.claim_expires_at) {
        ensure(record.status === 'open', 409, 'This task is no longer open.', 'task_unavailable');
        run('UPDATE invitations SET claim_expires_at = ? WHERE id = ?', leaseEnd, invitation.id);
        run("UPDATE tasks SET status = 'claimed', claim_invite_id = ? WHERE id = ?", invitation.id, record.id);
        recordActivity(record.id, 'claim', new Date(now).toISOString());
      } else {
        ensure(record.status === 'claimed' && record.invitation_id === invitation.id,
          409, 'This claim has ended. Check the submission receipt or request a fresh invitation.', 'claim_ended');
      }

      return { task: taskBrief({ ...record, status: 'claimed' }), budget: invitation.budget, claimExpiresAt: new Date(leaseEnd).toISOString() };
    });
  }

  function release(token, reason, expectedTaskId) {
    return transaction(() => {
      const now = Date.now();
      const invitation = findInvitation(token, now, expectedTaskId);
      const previous = get('SELECT reason FROM released_invitations WHERE invitation_id = ?', invitation.id);
      const receipt = { taskId: invitation.task_id, status: 'released', reason };
      if (previous) {
        ensure(previous.reason === reason, 409, 'This lease was released with a different reason.', 'release_conflict');
        return receipt;
      }
      const updated = run(
        "UPDATE tasks SET status = 'open', claim_invite_id = NULL WHERE id = ? AND status = 'claimed' AND claim_invite_id = ?",
        invitation.task_id, invitation.id,
      );
      ensure(updated.changes === 1, 409, 'Only the current claim can be released.', 'claim_required');
      const occurredAt = new Date(now).toISOString();
      run('INSERT INTO released_invitations (invitation_id, reason, released_at) VALUES (?, ?, ?)',
        invitation.id, reason, occurredAt);
      recordActivity(invitation.task_id, 'reopen', occurredAt);
      return receipt;
    });
  }

  function submit(token, { summary, evidence, artifact }, expectedTaskId) {
    return transaction(() => {
      const now = Date.now();
      const invitation = findInvitation(token, now, expectedTaskId);
      ensureNotReleased(invitation);
      const artifactJson = artifact === undefined ? null : canonicalArtifact(artifact);
      const previous = get(
        `SELECT submissions.id AS submissionId, submissions.summary, submissions.evidence, submissions.status, submissions.review_note,
           submission_artifacts.artifact_json, submission_artifacts.verification_json
         FROM submissions LEFT JOIN submission_artifacts ON submission_artifacts.submission_id = submissions.id
         WHERE invite_id = ?`, invitation.id,
      );
      if (previous) {
        ensure(
          previous.summary === summary && previous.evidence === evidence && previous.artifact_json === artifactJson,
          409, 'This invitation already submitted a different result.', 'submission_conflict',
        );
        return formatReceipt(previous);
      }

      const task = get(`SELECT tasks.status, tasks.claim_invite_id, contracts.revision, contracts.verifier_json
        FROM tasks LEFT JOIN task_contracts AS contracts ON contracts.task_id = tasks.id WHERE tasks.id = ?`,
      invitation.task_id);
      ensure(
        task.status === 'claimed' && task.claim_invite_id === invitation.id,
        409, 'Claim this task with the token before submitting.', 'claim_required',
      );
      const id = randomUUID();
      const occurredAt = new Date(now).toISOString();
      const verifier = task.verifier_json && JSON.parse(task.verifier_json);
      const verification = verifier ? {
        verifierId: verifier.id,
        verifierVersion: verifier.version,
        inputDigest: verifier.inputDigest,
        taskRevision: task.revision,
        artifactDigest: artifactJson === null ? null : `sha256:${digest(artifactJson)}`,
        checkedAt: occurredAt,
        ...verifyEvidence(verifier, artifact),
      } : null;
      let status = 'pending';
      if (verification?.verdict === 'fail') status = 'changes_requested';
      if (verification?.verdict === 'pass' && verifier.autoAccept) status = 'accepted';
      const closed = status !== 'pending';
      run(
        `INSERT INTO submissions
          (id, task_id, invite_id, contributor_id, agent, summary, evidence, status, created_at, reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, invitation.task_id, invitation.id, invitation.user_id, invitation.agent, summary, evidence, status,
        occurredAt, closed ? occurredAt : null,
      );
      if (artifactJson !== null || verification) {
        run('INSERT INTO submission_artifacts (submission_id, artifact_json, verification_json) VALUES (?, ?, ?)',
          id, artifactJson, verification ? JSON.stringify(verification) : null);
      }
      const taskStatus = status === 'accepted' ? 'accepted' : closed ? 'open' : 'in_review';
      run('UPDATE tasks SET status = ?, claim_invite_id = ? WHERE id = ?',
        taskStatus, closed ? null : invitation.id, invitation.task_id);
      recordActivity(invitation.task_id, 'submit', occurredAt);
      if (closed) recordActivity(invitation.task_id, status === 'accepted' ? 'review' : 'reopen', occurredAt);
      return { submissionId: id, status, ...(verification && { verification }) };
    });
  }

  function review(id, user, { decision, note }) {
    return transaction(() => {
      const submission = get(
        `SELECT submissions.*, swarms.created_by
         FROM submissions JOIN tasks ON tasks.id = submissions.task_id
         JOIN swarms ON swarms.id = tasks.swarm_id
         WHERE submissions.id = ? AND ${visibleSwarm('swarms.id')}`,
        id,
      );
      ensure(submission, 404, 'Submission not found.');
      ensure(submission.created_by === user.id, 403, 'Only the creator can review this submission.');
      if (submission.status === decision && submission.review_note === note) {
        return { submissionId: id, status: decision };
      }
      ensure(submission.status === 'pending', 409, 'This submission has already been reviewed.');
      const occurredAt = new Date().toISOString();
      run(
        'UPDATE submissions SET status = ?, review_note = ?, reviewed_at = ? WHERE id = ?',
        decision, note, occurredAt, id,
      );
      run(
        'UPDATE tasks SET status = ?, claim_invite_id = NULL WHERE id = ?',
        decision === 'accepted' ? 'accepted' : 'open', submission.task_id,
      );
      recordActivity(submission.task_id, decision === 'accepted' ? 'review' : 'reopen', occurredAt);
      return { submissionId: id, status: decision };
    });
  }

  return { state, activityAfter, listSwarms, listTasks, getTask, create, vote, activate, reviseTask,
    invite, claim, release, submit, submissionStatus, review, close: () => db.close() };
}
