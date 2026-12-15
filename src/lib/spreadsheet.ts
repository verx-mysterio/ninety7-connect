"use client";

import JSZip from "jszip";

export interface ParsedSheet {
  name: string;
  rows: string[][];
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

export function parseCsvOrTsv(text: string, delimiter = ","): ParsedSheet[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const rows: string[][] = [];
  for (const line of lines) {
    if (!line.trim() && rows.length > 0) continue;
    rows.push(splitDelimitedLine(line, delimiter));
    if (rows.length >= 250) break;
  }
  return [{ name: "Sheet1", rows }];
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[0-9]/g, "").toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

export async function parseXlsxBuffer(buffer: ArrayBuffer): Promise<ParsedSheet[]> {
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();

  // 1. Shared strings table
  const sharedStrings: string[] = [];
  const sharedStringsFile = zip.file("xl/sharedStrings.xml");
  if (sharedStringsFile) {
    const xml = await sharedStringsFile.async("string");
    const doc = parser.parseFromString(xml, "application/xml");
    const siNodes = Array.from(doc.getElementsByTagName("si"));
    for (const si of siNodes) {
      const tNodes = Array.from(si.getElementsByTagName("t"));
      sharedStrings.push(tNodes.map((t) => t.textContent || "").join(""));
    }
  }

  // 2. Workbook sheet names + relationship targets
  const sheetInfos: Array<{ name: string; path: string }> = [];
  const wbFile = zip.file("xl/workbook.xml");
  const relsFile = zip.file("xl/_rels/workbook.xml.rels");
  if (wbFile) {
    const wbDoc = parser.parseFromString(await wbFile.async("string"), "application/xml");
    const relMap = new Map<string, string>();
    if (relsFile) {
      const relsDoc = parser.parseFromString(await relsFile.async("string"), "application/xml");
      for (const rel of Array.from(relsDoc.getElementsByTagName("Relationship"))) {
        const id = rel.getAttribute("Id") || "";
        const target = rel.getAttribute("Target") || "";
        if (id && target) {
          relMap.set(id, target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^xl\//, "")}`);
        }
      }
    }

    const sheets = Array.from(wbDoc.getElementsByTagName("sheet"));
    sheets.forEach((sh, idx) => {
      const name = sh.getAttribute("name") || `Sheet${idx + 1}`;
      const rId =
        sh.getAttribute("r:id") ||
        sh.getAttributeNS(
          "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
          "id"
        ) ||
        "";
      const path = relMap.get(rId) || `xl/worksheets/sheet${idx + 1}.xml`;
      sheetInfos.push({ name, path });
    });
  }

  if (sheetInfos.length === 0) {
    for (const key of Object.keys(zip.files)) {
      if (key.startsWith("xl/worksheets/sheet") && key.endsWith(".xml")) {
        sheetInfos.push({ name: key.split("/").pop()?.replace(".xml", "") || "Sheet", path: key });
      }
    }
  }

  const parsedSheets: ParsedSheet[] = [];
  for (const info of sheetInfos.slice(0, 6)) {
    const file = zip.file(info.path);
    if (!file) continue;
    const doc = parser.parseFromString(await file.async("string"), "application/xml");
    const rowNodes = Array.from(doc.getElementsByTagName("row"));
    const rows: string[][] = [];
    for (const rowNode of rowNodes.slice(0, 250)) {
      const rowArr: string[] = [];
      const cells = Array.from(rowNode.getElementsByTagName("c"));
      for (const cell of cells) {
        const ref = cell.getAttribute("r") || "";
        const colIdx = ref ? colRefToIndex(ref) : rowArr.length;
        const type = cell.getAttribute("t") || "";
        let value = "";
        if (type === "inlineStr") {
          const tNodes = Array.from(cell.getElementsByTagName("t"));
          value = tNodes.map((t) => t.textContent || "").join("");
        } else {
          const vNode = cell.getElementsByTagName("v")[0];
          const raw = vNode?.textContent || "";
          if (type === "s") {
            value = sharedStrings[Number(raw)] ?? raw;
          } else if (type === "b") {
            value = raw === "1" ? "TRUE" : "FALSE";
          } else {
            value = raw;
          }
        }
        while (rowArr.length <= colIdx) rowArr.push("");
        rowArr[colIdx] = value;
      }
      rows.push(rowArr);
    }
    parsedSheets.push({ name: info.name, rows });
  }

  return parsedSheets;
}
