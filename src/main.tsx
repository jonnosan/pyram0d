import { openOnce } from "./firefox.js";
import { render } from "preact";
import { followAddress } from "./address.js";
import { Page } from "./app.js";
import { bench } from "./firmware/bench.js";
import { Model } from "./model.js";

const root = document.getElementById("app");
const model = new Model({ demoOnly: __DEMO_ONLY__ });
followAddress(model, undefined, bench(model));
openOnce();
if (root) render(<Page app={model} />, root);
