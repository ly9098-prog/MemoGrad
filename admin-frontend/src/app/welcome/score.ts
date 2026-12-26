import type { IProject, IRafDriver, types } from "@theatre/core";
import { chapters, screens } from "./timeline";

export function bindScore(project: IProject, props: typeof types) {
  const unit = (initial = 0) => props.number(initial, { range: [0, 1] });
  const sheet = project.sheet("Welcome");
  const ambient = project.sheet("Ambient");
  const showcase = project.sheet("Showcase");
  const stance = showcase.object("Stance", { arms: props.number(0, { range: [0, 2] }), poise: unit(), nod: 0 });
  const trip = project.sheet("Trip");
  const tumble = trip.object("Tumble", {
    pose: props.number(0, { range: [0, 6] }), pitch: 0, roll: 0, wobble: 0,
    slide: 0, lift: 0, squash: unit(), lag: 0, follow: unit(),
  });
  const reaction = project.sheet("Reaction");
  const laughter = project.sheet("Laughter");
  const chuckle = laughter.object("Chuckle", {
    amount: unit(), bend: 0, sway: 0, jaw: unit(), bounce: 0,
    hands: props.number(0, { range: [0, 2] }), open: unit(), turn: 0,
  });
  const desk = project.sheet("Desk");
  const comet = desk.object("Comet", { travel: unit(), pop: 0, flash: 0, stamp: 0 });
  const power = project.sheet("Power");
  const pout = power.object("Pout", {
    press: unit(), closeup: unit(), slump: unit(), droop: unit(), tear: unit(), quiver: 0,
  });
  const greeting = reaction.object("Greeting", {
    tilt: 0, nod: 0, stretch: 0, blink: unit(1), shine: 0, lift: unit(),
  });
  const camera = sheet.object("Camera", {
    distance: 15.4, yaw: 0, pitch: 0, dive: unit(), floor: unit(), bank: 0, card: 0, focus: 0, pan: 0,
  });
  const scenery = sheet.object("Scenery", {
    depth: 0, caption: unit(1), chapter: props.number(0, { range: [0, chapters.length - 1] }),
    sparkle: 0, room: unit(1), glare: 0, sunlight: unit(), haze: unit(),
  });
  const frog = sheet.object("Frog", {
    belly: unit(1), lean: props.number(0, { range: [-.24, .24] }), nod: props.number(0, { range: [-.22, .22] }),
    turn: props.number(0, { range: [-1.2, 1.2] }), gaze: props.number(0, { range: [-.05, .05] }),
  });
  const review = sheet.object("Review", { flip: 0, release: unit(), spin: 0, tray: 0, badge: 1 });
  const phone = sheet.object("Phone", {
    rise: 1, turn: 0, tilt: 0, screen: props.number(0, { range: [0, screens.length - 1] }), sheen: 0,
  });
  const idle = ambient.object("Idle", { breath: unit(), blink: unit(1), drift: 0, glimmer: 0, clock: 0 });
  const run = ambient.object("Run", { stride: 0, bank: 0, dip: unit() });

  return {
    sequence: sheet.sequence,
    ambient: ambient.sequence,
    showcase: showcase.sequence,
    trip: trip.sequence,
    reaction: reaction.sequence,
    laughter: laughter.sequence,
    desk: desk.sequence,
    power: power.sequence,
    subscribe(driver: IRafDriver, redraw: () => void) {
      const subscriptions = [camera, scenery, frog, review, phone, greeting, chuckle, comet, pout, tumble, stance]
        .map((object) => object.onValuesChange(redraw, driver));
      subscriptions.push(idle.onValuesChange(() => {
        if (scenery.value.chapter < 2.5) redraw();
      }, driver));
      subscriptions.push(run.onValuesChange(() => {
        if (camera.value.floor > .14 && scenery.value.room > 0) redraw();
      }, driver));
      return () => subscriptions.forEach((unsubscribe) => unsubscribe());
    },
    read: (offset = 0, boost = 0) => ({
      boost,
      stance: stance.value,
      tumble: tumble.value,
      chuckle: chuckle.value, comet: comet.value, pout: pout.value,
      camera: camera.value, scenery: scenery.value, frog: frog.value,
      review: review.value, phone: phone.value, idle: idle.value, greeting: greeting.value,
      run: { ...run.value, stride: run.value.stride + offset },
    }),
  };
}

export type Frame = ReturnType<ReturnType<typeof bindScore>["read"]>;
