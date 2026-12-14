import Database from 'better-sqlite3';
import { agentFiles } from './agent-settings.js';
import { resolve } from 'node:path';
import { openStudioStore } from './studio-store.js';
import { agentAccess, documentFlow } from './agent-access.js';

const root = resolve(import.meta.dirname, '../../../.local');
const db = new Database(resolve(root, 'studio.sqlite'), {
  fileMustExist: true,
});
try {
  const [command, label = '', limit, ...flows] = process.argv.slice(2);
  const store = openStudioStore(db),
    access = agentAccess(db),
    files = agentFiles(root, access);
  if (command === 'flows') {
    for (const row of store.listWorkflows()) {
      const flow = store.workflow(row.id);
      if (documentFlow(flow.definition))
        console.log(flow.id + '@' + flow.version, flow.definition.name);
    }
  } else if (command === 'grant') {
    const pins = flows.map((arg) => {
      const [flowId = '', version, ...rest] = arg.split('@');
      if (rest.length || !version) throw Error('Expected id@version');
      return { flowId, version: Number(version) };
    });
    console.log(
      JSON.stringify(files.grant(store, label, pins, Number(limit)), null, 2),
    );
  } else if (command === 'list') {
    console.table(
      db
        .prepare(
          'SELECT id,label,maxRuns,expires,pins FROM agent_grants WHERE expires>?',
        )
        .all(Date.now()),
    );
  } else if (command === 'revoke') {
    files.revoke(label);
    console.log('Revoked', label);
  } else
    throw Error(
      'Use flows | grant <name> <0-100> <id>@<version> ... | list | revoke <grant-id>',
    );
} finally {
  db.close();
}
