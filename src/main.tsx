import { render } from "preact";
import { Page } from "./app.js";
import { Model } from "./model.js";

const root = document.getElementById("app");
const model = new Model({ demoOnly: __DEMO_ONLY__ });
if (root) render(<Page app={model} />, root);
