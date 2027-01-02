import { initializeWorkspace, updateWorkspace, workspaceMessage, workspaceState } from "./workspace-client";

void initializeWorkspace().then(() => import("./main")).catch(error => {
  // Never mount an accidentally local workbench after a configuration error.
  const root = document.getElementById("root")!;
  const text = document.createElement("p");
  text.textContent = workspaceMessage(error);
  const retry = document.createElement("button");
  retry.textContent = "重试";
  retry.onclick = () => location.reload();
  root.replaceChildren(text, retry);
  if (workspaceState().damaged) {
    const reset = document.createElement("button");
    reset.textContent = "重置损坏的配对记录";
    reset.onclick = () => void updateWorkspace("forget").catch(reason => { text.textContent = workspaceMessage(reason); });
    root.append(reset);
  }
});
