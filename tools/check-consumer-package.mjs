import { fileURLToPath } from 'node:url';
import { parseConsumerOptions, verifyConsumer } from './distribution/consumer.mjs';

verifyConsumer(fileURLToPath(new URL('../', import.meta.url)), parseConsumerOptions(process.argv.slice(2)));
