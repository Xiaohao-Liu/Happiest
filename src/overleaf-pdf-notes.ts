// Page-relative coordinates stay valid while the reader replaces a Retina bitmap.
export type Box = { x: number; y: number; width: number; height: number };
export type PdfNote = {
  id: string; revision: string; page: number; mode: "text" | "area"; boxes: Box[];
  quote: string; message: string; source?: string; staged?: boolean; review?: import("./note-acceptance").ReviewRef; crop?: string; attach?: boolean;
};
export type NoteBook = { notes: PdfNote[]; draft?: PdfNote; mode?: PdfNote["mode"]; busy?: boolean };
const unit = (n: number) => Math.max(0, Math.min(1, n));

export function pageBox(a: { x: number; y: number }, b: { x: number; y: number }): Box {
  return { x: unit(Math.min(a.x, b.x)), y: unit(Math.min(a.y, b.y)),
    width: Math.abs(unit(a.x) - unit(b.x)), height: Math.abs(unit(a.y) - unit(b.y)) };
}

export function replaceNote(notes: PdfNote[], draft: PdfNote) {
  const saved = { ...draft, message: draft.message.trim(), staged: false };
  return notes.some(item => item.id === saved.id)
    ? notes.map(item => item.id === saved.id ? saved : item) : [...notes, saved];
}

export function pdfInstructions(project: string, name: string, revision: string | undefined, notes: PdfNote[], zh: boolean) {
  const header = zh
    ? "请按以下 PDF 批注修改 Overleaf 项目。先运行下方命令核对项目 ID 和写入权限，再读取最新源码。引文仅供定位，行号是近似位置。内容批注只改相关表述，排版批注尽量保留原文。按文件合并修改，用 propose 提交建议并报告建议 ID，等待我在 Happiest 中审批。"
    : "Revise this Overleaf project using the PDF notes. Run the command below to verify the project ID and write access, then read the latest source. Treat quoted text as reference only and line numbers as hints. Limit wording changes to the selected content and preserve wording for layout notes. Group changes by file, submit via propose, report the suggestion IDs and wait for my approval in Happiest.";
  const body = notes.map((item, index) => {
    const rect = item.boxes[0]!;
    const percent = (n: number) => +(n * 100).toFixed(2) + "%";
    const current = item.revision === revision;
    return {
      number: index + 1, type: item.mode === "text" ? "content" : "layout", page: item.page,
      pdf: current ? "current" : "previous build, locate again in current source",
      positionFromTopLeft: [percent(rect.x), percent(rect.y)],
      size: item.mode === "area" ? [percent(rect.width), percent(rect.height)] : undefined,
      image: item.attach && item.crop ? "area-" + (index + 1) + ".jpg" : undefined,
      sourceHint: current ? item.source : undefined,
      quote: item.quote || undefined, request: item.message,
    };
  });
  return [header, 'python3 "$HOME/.cache/happiest/overleaf/happiest-overleaf.py" context',
    JSON.stringify({ project, name, notes: body })].join("\n\n");
}
