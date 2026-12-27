import type { Frame } from "./score";

export type PointerFocus = { horizontal: number; vertical: number; amount: number };

export function stanceWeights(arms: number, amount: number) {
  const ponder = Math.max(0, 1 - arms) * amount;
  const crossed = Math.max(0, 2 * arms - 3) * amount;
  const weave = Math.max(0, 1 - 2 * Math.abs(arms - 1.5)) * amount;
  const unlock = amount - ponder - crossed - weave;
  return { ponder, unlock, weave, crossed, chin: ponder + .47 * unlock + .115 * weave };
}

export function handWeights(arms: number[], belly: number, hands: number) {
  const lift = Math.min(2, Math.max(0, hands));
  arms[0] = belly * Math.max(0, 1 - lift);
  arms[1] = 1 - Math.abs(lift - 1);
  arms[2] = Math.max(0, lift - 1);
}

function ease(value: number) {
  const progress = Math.min(1, Math.max(0, value));
  return progress * progress * (3 - 2 * progress);
}

export function laughPose({ bend, bounce, jaw, open, hands, sway }: Frame["chuckle"]) {
  const smile = ease(jaw / .45);
  const grip = ease(hands - 1);
  const cradle = smile * (1 - Math.min(1, hands));
  const arch = ease(-bend / .46) * cradle;
  const fold = ease(bend / .44) * cradle;
  const crouch = ease(.34 * smile + .9 * bend - 3.4 * bounce + .18 * grip);
  const pitch = bend * (1.23 - .34 * grip) + .064 * fold + .055 * arch;
  const spine = Math.sin(.63 * pitch);
  return {
    crouch, spine, pitch, fold, arch,
    roll: sway * .48,
    sink: .343 * crouch,
    recoil: 1.08 * spine + .22 * bend,
    shrug: smile * (.21 + .47 * crouch + .28 * jaw) * (1 - .63 * grip - .4 * arch),
    squint: smile * (1 - ease(open)),
  };
}
