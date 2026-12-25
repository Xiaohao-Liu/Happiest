import { invoke } from "./native";
import { uiText } from "./ui-language";
import { clipboardImageName, fileData } from "./terminal-tools";

export type Upload = "local" | { dropId: string } | { files: File[]; clipboard: boolean; dropped?: boolean };

export async function uploadFiles(session: { machineId: string; id: string }, source: Upload, describe: (error: unknown) => string) {
  const paths: string[] = [];
  const errors: string[] = [];
  try {
    const target = { machineId: session.machineId, sessionId: session.id };
    if (source === "local") {
      const path = await invoke<string | null>("add_session_file", target);
      if (path) paths.push(path);
    } else if ("dropId" in source) {
      const result = await invoke<{ paths: string[]; errors: string[] }>("drop_session_files", { ...target, dropId: source.dropId });
      paths.push(...result.paths);
      errors.push(...result.errors);
    } else {
      if (source.files.length > 64) {
        throw new Error(uiText("每次最多可添加 64 个文件。", "Add up to 64 files at a time."));
      }
      for (const file of source.files) {
        const name = source.clipboard ? clipboardImageName(file) : file.name;
        try {
          if (file.size > 24 * 1024 * 1024) {
            throw new Error(uiText("每个文件不能超过 24 MiB。", "Files must be 24 MiB or smaller."));
          }
          const path = await invoke<string | null>("upload_session_file", { ...target, name, data: await fileData(file) });
          if (path) paths.push(path);
        } catch (error) {
          errors.push(name + " · " + describe(error));
        }
      }
    }
  } catch (error) {
    errors.push(describe(error));
  }
  return { paths, errors };
}
