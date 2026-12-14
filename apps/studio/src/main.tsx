import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/shadcn.css";
import "./styles/index.less";

createRoot(document.getElementById("root")!).render(<App />);
