"use client";
import { FilesScreen } from "@/modules/files/ui/files-screen";
import type { FilesScreenView, FilesTreeData, TreeFolder } from "@/modules/files/ui/types";

/** Files screens with sample data (dev only, ADR-030). */
// Whole hours, so the server and the browser render the same times.
const hoursAgo = (h: number) =>
  new Date((Math.floor(Date.now() / 3_600_000) - h) * 3_600_000).toISOString();

const done = () => Promise.resolve({ ok: true as const, data: null });
const actions = {
  createFolder: done,
  renameFolder: done,
  deleteFolder: done,
  addFiles: done,
  deleteEntry: done,
  setRight: done,
  createLink: async () => ({
    ok: true as const,
    data: { token: "x".repeat(43), expiresAt: "2027-01-05T10:00:00Z" },
  }),
  removeRight: done,
};

const staff = [
  { id: "u1", name: "Ana Rusu" },
  { id: "u2", name: "Ion Popa" },
  { id: "u3", name: "Elena Ciobanu" },
];

const tree: FilesTreeData = {
  own: [{ id: "f9", name: "Concedii", hasFolders: false }],
  shared: [
    { id: "f1", name: "Contracte 2026", hasFolders: true },
    { id: "f2", name: "Montaj: Botanica 3", hasFolders: true },
    { id: "f3", name: "Proceduri interne", hasFolders: false },
  ],
  owners: staff,
  bin: true,
  links: true,
  levels: {
    "folder:f1": [
      { id: "f4", name: "Anexe", hasFolders: false },
      { id: "f5", name: "Semnate", hasFolders: false },
    ],
  },
};
const loadFolders = () => Promise.resolve({ ok: true as const, data: [] as TreeFolder[] });

const top: FilesScreenView = {
  space: "shared",
  owner: null,
  search: null,
  folder: null,
  path: [],
  level: "write",
  folders: [
    { id: "f1", name: "Contracte 2026", createdAt: hoursAgo(30), level: "manage" },
    { id: "f2", name: "Montaj: Botanica 3", createdAt: hoursAgo(80), level: "write" },
    { id: "f3", name: "Proceduri interne", createdAt: hoursAgo(400), level: "read" },
  ],
  entries: [],
};

const folder: FilesScreenView = {
  space: "shared",
  owner: null,
  search: null,
  folder: { id: "f1", name: "Contracte 2026", isTop: true },
  path: [{ id: "f1", name: "Contracte 2026" }],
  level: "manage",
  folders: [
    { id: "f4", name: "Anexe", createdAt: hoursAgo(20), level: null },
    { id: "f5", name: "Semnate", createdAt: hoursAgo(26), level: null },
  ],
  entries: [
    {
      id: "e1",
      createdAt: hoursAgo(2),
      file: { name: "Contract 45-2026.pdf", mimeType: "application/pdf", sizeBytes: 482_000 },
    },
    {
      id: "e2",
      createdAt: hoursAgo(5),
      file: {
        name: "Deviz lift Dacia 23.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        sizeBytes: 64_200,
      },
    },
    {
      id: "e3",
      createdAt: hoursAgo(28),
      file: { name: "Cabina montata.jpg", mimeType: "image/jpeg", sizeBytes: 2_400_000 },
    },
    { id: "e4", createdAt: hoursAgo(1), file: null },
  ],
};

export function FilesPreviewScreen({ which }: { which: "top" | "folder" }) {
  return (
    <FilesScreen
      view={which === "top" ? top : folder}
      tree={tree}
      loadFolders={loadFolders}
      staff={staff}
      rights={
        which === "folder"
          ? [
              { userId: "u1", level: "manage" },
              { userId: "u2", level: "write" },
              { userId: "u3", level: "read" },
            ]
          : null
      }
      actions={actions}
    />
  );
}
