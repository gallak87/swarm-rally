import { createRallyClient, type Receipt, type Result } from '@swarmrally/client';

export async function contribute(taskId: string, token: string, result: Result): Promise<Receipt> {
  const client = createRallyClient({ token });
  const brief = await client.getTask(taskId);
  await client.claim(brief.id);
  return client.submit(result, brief.id);
}
