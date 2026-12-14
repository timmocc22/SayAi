import { AssetsPanel } from "../AssetsPanel";
import { ScriptPanel } from "../ScriptPanel";
import "./index.less";

export function PrepWorkspace() {
  return (
    <div className="prep-workspace">
      <section className="prep-left">
        <ScriptPanel />
      </section>
      <section className="prep-right">
        <AssetsPanel />
      </section>
    </div>
  );
}
