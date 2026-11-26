import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const users = Object.freeze({
  maya: { id: 'maya', name: 'Maya Chen' },
  jules: { id: 'jules', name: 'Jules Rivera' },
});

const inviteLifetime = 30 * 60 * 1000;
const claimLifetime = 2 * 60 * 60 * 1000;
const receiptLifetime = 7 * 24 * 60 * 60 * 1000;

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function ensure(condition, status, message) {
  if (!condition) throw new RequestError(status, message);
}

function digest(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function openStore(path, seed) {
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
  `);

  const get = (sql, ...params) => db.prepare(sql).get(...params);
  const all = (sql, ...params) => db.prepare(sql).all(...params);
  const run = (sql, ...params) => db.prepare(sql).run(...params);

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

  function insertSwarm(swarm) {
    run(
      `INSERT INTO swarms (id, title, idea, goal, inputs, criteria, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      swarm.id, swarm.title, swarm.idea, swarm.goal, swarm.inputs, swarm.criteria,
      swarm.status, swarm.createdBy, swarm.createdAt,
    );
    swarm.tasks.forEach((task, position) => {
      run(
        'INSERT INTO tasks (id, swarm_id, title, description, criteria, position) VALUES (?, ?, ?, ?, ?, ?)',
        task.id, swarm.id, task.title, task.description, task.criteria, position,
      );
    });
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
    return all(`SELECT ${activityFields} FROM activity WHERE id > ? ORDER BY id LIMIT 100`, id);
  }

  function state(user) {
    return transaction(() => {
      const swarms = all(
        `SELECT swarms.*, COUNT(votes.user_id) AS votes, MAX(votes.user_id = ?) AS voted_by_me
         FROM swarms LEFT JOIN votes ON votes.swarm_id = swarms.id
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
        `SELECT tasks.*, invitations.claim_expires_at
         FROM tasks LEFT JOIN invitations ON invitations.id = tasks.claim_invite_id
         ORDER BY tasks.position`,
      )) {
        const task = {
          id: row.id,
          title: row.title,
          description: row.description,
          criteria: row.criteria,
          status: row.status === 'claimed' && row.claim_expires_at <= Date.now() ? 'open' : row.status,
          submissions: [],
        };
        swarmsById.get(row.swarm_id).tasks.push(task);
        tasksById.set(task.id, task);
      }

      for (const row of all(
        `SELECT submissions.* FROM submissions
         JOIN tasks ON tasks.id = submissions.task_id
         JOIN swarms ON swarms.id = tasks.swarm_id
         WHERE submissions.status = 'accepted' OR submissions.contributor_id = ? OR swarms.created_by = ?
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
        tasksById.get(row.task_id).submissions.push(submission);
      }

      for (const row of all(`
        SELECT tasks.swarm_id, submissions.contributor_id, COUNT(*) AS accepted_count
        FROM submissions JOIN tasks ON tasks.id = submissions.task_id
        WHERE submissions.status = 'accepted' AND submissions.invite_id IS NOT NULL
        GROUP BY tasks.swarm_id, submissions.contributor_id
        ORDER BY accepted_count DESC, submissions.contributor_id
      `)) {
        swarmsById.get(row.swarm_id).leaderboard.push({
          contributorId: row.contributor_id,
          contributor: users[row.contributor_id].name,
          acceptedCount: row.accepted_count,
        });
      }
      const activity = all(`SELECT ${activityFields} FROM activity ORDER BY id DESC LIMIT 50`);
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
      ensure(get('SELECT id FROM swarms WHERE id = ?', id), 404, 'Swarm not found.');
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
    const swarm = get('SELECT created_by FROM swarms WHERE id = ?', id);
    ensure(swarm, 404, 'Swarm not found.');
    ensure(swarm.created_by === user.id, 403, 'Only the creator can activate this swarm.');
    run("UPDATE swarms SET status = 'active' WHERE id = ?", id);
    return { id, status: 'active' };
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
        `SELECT tasks.status, swarms.status AS swarm_status
         FROM tasks JOIN swarms ON swarms.id = tasks.swarm_id WHERE tasks.id = ?`,
        taskId,
      );
      ensure(task, 404, 'Task not found.');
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

  function findInvitation(token, now) {
    const invitation = get('SELECT * FROM invitations WHERE token_hash = ?', digest(token));
    ensure(invitation, 401, 'Invalid agent token.');
    ensureActiveInvitation(invitation, now);
    return invitation;
  }

  function submissionStatus(token) {
    const now = Date.now();
    const receipt = get(
      `SELECT invitations.expires_at, invitations.claim_expires_at,
         submissions.id AS submissionId, submissions.status, submissions.created_at, submissions.review_note
       FROM invitations LEFT JOIN submissions ON submissions.invite_id = invitations.id
       WHERE invitations.token_hash = ?`, digest(token),
    );
    ensure(receipt, 401, 'Invalid agent token.');
    if (!receipt.submissionId) {
      ensureActiveInvitation(receipt, now);
      throw new RequestError(404, 'No submission for this token yet.');
    }
    ensure(Date.parse(receipt.created_at) + receiptLifetime > now, 401, 'Submission receipt expired.');
    const result = { submissionId: receipt.submissionId, status: receipt.status };
    if (receipt.review_note) result.reviewNote = receipt.review_note;
    return result;
  }

  function claim(token) {
    return transaction(() => {
      const now = Date.now();
      const invitation = findInvitation(token, now);
      releaseExpiredClaim(invitation.task_id, now);
      const { status, ...task } = get(
        `SELECT tasks.id, tasks.title, tasks.description, tasks.criteria, tasks.status,
           swarms.id AS swarmId, swarms.title AS swarmTitle, swarms.goal, swarms.inputs,
           swarms.criteria AS acceptanceCriteria
         FROM tasks JOIN swarms ON swarms.id = tasks.swarm_id WHERE tasks.id = ?`,
        invitation.task_id,
      );
      const leaseEnd = invitation.claim_expires_at ?? now + claimLifetime;

      if (!invitation.claim_expires_at) {
        ensure(status === 'open', 409, 'This task is no longer open.');
        run('UPDATE invitations SET claim_expires_at = ? WHERE id = ?', leaseEnd, invitation.id);
        run("UPDATE tasks SET status = 'claimed', claim_invite_id = ? WHERE id = ?", invitation.id, task.id);
        recordActivity(task.id, 'claim', new Date(now).toISOString());
      }

      return { task, budget: invitation.budget, claimExpiresAt: new Date(leaseEnd).toISOString() };
    });
  }

  function submit(token, { summary, evidence }) {
    return transaction(() => {
      const now = Date.now();
      const invitation = findInvitation(token, now);
      const previous = get('SELECT id, summary, evidence, status FROM submissions WHERE invite_id = ?', invitation.id);
      if (previous) {
        ensure(
          previous.summary === summary && previous.evidence === evidence,
          409, 'This invitation already submitted a different result.',
        );
        return { submissionId: previous.id, status: previous.status };
      }

      const task = get('SELECT status, claim_invite_id FROM tasks WHERE id = ?', invitation.task_id);
      ensure(
        task.status === 'claimed' && task.claim_invite_id === invitation.id,
        409, 'Claim this task with the token before submitting.',
      );
      const id = randomUUID();
      const occurredAt = new Date(now).toISOString();
      run(
        `INSERT INTO submissions
          (id, task_id, invite_id, contributor_id, agent, summary, evidence, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        id, invitation.task_id, invitation.id, invitation.user_id, invitation.agent, summary, evidence,
        occurredAt,
      );
      run("UPDATE tasks SET status = 'in_review' WHERE id = ?", invitation.task_id);
      recordActivity(invitation.task_id, 'submit', occurredAt);
      return { submissionId: id, status: 'pending' };
    });
  }

  function review(id, user, { decision, note }) {
    return transaction(() => {
      const submission = get(
        `SELECT submissions.*, swarms.created_by
         FROM submissions JOIN tasks ON tasks.id = submissions.task_id
         JOIN swarms ON swarms.id = tasks.swarm_id WHERE submissions.id = ?`,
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

  return { state, activityAfter, create, vote, activate, invite, claim, submit, submissionStatus, review, close: () => db.close() };
}
