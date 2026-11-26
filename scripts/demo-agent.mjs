import { demoSwarm } from '../demo/seed.mjs';
import { runDemoTask } from '../demo/reproduce.mjs';

async function main() {
  const [token, address = 'http://127.0.0.1:4173', ...extra] = process.argv.slice(2);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token ?? '') || extra.length) {
    throw new Error('Usage: node scripts/demo-agent.mjs <token> [http://127.0.0.1:4173]');
  }
  const url = new URL(address);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Pass a local Swarm Rally origin, such as http://127.0.0.1:4173.');
  }
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1';

  async function post(action, body) {
    const response = await fetch(new URL('/api/agent/' + action, url), {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Request failed (' + response.status + ').');
    return data;
  }

  const { task, budget } = await post('claim', {});
  if (task.swarmId !== demoSwarm.id) {
    throw new Error('This runner only produces evidence for the seeded cancer figures swarm. Use the general handoff to finish this claim.');
  }
  console.log('Claimed ' + task.title + ' · volunteer budget ' + budget);
  const result = runDemoTask(task.id);
  console.log(result.summary);
  const submission = await post('submit', result);
  console.log('Submission ' + submission.submissionId + ' · ' + submission.status);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
