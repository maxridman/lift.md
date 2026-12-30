import { generateVAPIDKeys } from "web-push";

/**
 * Prints a new VAPID key pair for push notifications (ADR-119). Store it as
 * the environment's variables only; never commit it. Replacing a pair in use
 * means every device has to be turned on again.
 */
const { publicKey, privateKey } = generateVAPIDKeys();
process.stdout.write(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\n`);
