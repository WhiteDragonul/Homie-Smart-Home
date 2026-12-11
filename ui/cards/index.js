// Card registry. Add a card: create cards/<name>.js, import it here.
import climate from "./climate.js";
import door from "./door.js";
import alarm from "./alarm.js";
import devices from "./devices.js";
import sos from "./sos.js";
import inactivity from "./inactivity.js";
import schedule from "./schedule.js";
import medication from "./medication.js";
import camera from "./camera.js";
import assistant from "./assistant.js";
import lights from "./lights.js";
import scenes from "./scenes.js";
import rules from "./rules.js";
import away from "./away.js";
import intercom from "./intercom.js";
import gallery from "./gallery.js";
import defense from "./defense.js";
import audit from "./audit.js";
import phone from "./phone.js";
import profile from "./profile.js";
import access from "./access.js";
import dev from "./dev.js";

export const CARDS = [sos, inactivity, medication, door, intercom, climate, scenes, rules, away, lights, assistant, alarm, devices,
  schedule, camera, gallery, defense, audit, phone, profile, access, dev];
