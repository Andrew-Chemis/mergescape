// Run a command with a fresh AWS Emulator beside it, then stop the emulator:
//
//   node tools/with-emulator.mjs pnpm test
//
// The backend tests use the emulator when they find AWS_EMULATOR_ENDPOINT (packages/backend/test/emulator.ts).
// The emulator is a Linux program, so on Windows run this inside WSL. Its state is in memory, it listens on
// 127.0.0.1 only, and it accepts only the key pair it makes for this run, so nothing here can reach AWS.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('usage: node tools/with-emulator.mjs <command> [arguments]');
  process.exit(2);
}

const emulator = spawn(
  process.env.AWS_EMULATOR_BIN ?? 'aws-emulator',
  // Any free port. The idle timeout stops an emulator whose parent was killed.
  ['--port', '0', '--telemetry', 'off', '--idle-timeout', '900'],
  { stdio: ['ignore', 'pipe', 'inherit'] },
);

// The startup line is the one part of the log AWS keeps stable: it names the address and the files.
const started = new Promise((resolve, reject) => {
  createInterface({ input: emulator.stdout }).on('line', (line) => {
    try {
      const { fields } = JSON.parse(line);
      if (fields?.message === 'emulator server information') {
        resolve(fields);
      }
    } catch {
      // Not a JSON line; nothing to read.
    }
  });
  emulator.on('error', (error) =>
    reject(
      error.code === 'ENOENT'
        ? new Error(
            'aws-emulator is not installed. See "Tests against the AWS Emulator" in CONTRIBUTING.md, or set AWS_EMULATOR_BIN.',
          )
        : error,
    ),
  );
  emulator.on('exit', (code) => reject(new Error(`aws-emulator exited with code ${code}`)));
});

let server;
try {
  server = await started;
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const child = spawn(command, args, {
  stdio: 'inherit',
  env: {
    ...process.env,
    AWS_EMULATOR_ENDPOINT: server.endpoint_url,
    AWS_EMULATOR_CREDENTIALS_FILE: join(dirname(server.ca_file), 'emulator_credentials'),
    NODE_EXTRA_CA_CERTS: server.ca_file,
  },
});

const stop = (code) => {
  emulator.kill('SIGTERM');
  process.exitCode = code;
};
child.on('error', (error) => {
  console.error(`${command}: ${error.message}`);
  stop(1);
});
child.on('exit', (code, signal) => stop(signal ? 1 : (code ?? 1)));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}
