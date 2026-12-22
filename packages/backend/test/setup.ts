import { afterEach } from 'vitest';
import { closeMirrors, EMULATOR_ENDPOINT } from './emulator';

if (EMULATOR_ENDPOINT) {
  afterEach(async () => {
    const differences = await closeMirrors();
    if (differences.length > 0) {
      throw new Error(`the fake and the AWS Emulator disagree:\n${differences.join('\n')}`);
    }
  });
}
