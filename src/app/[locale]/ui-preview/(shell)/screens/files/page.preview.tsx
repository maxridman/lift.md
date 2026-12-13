import { FilesPreviewScreen } from "@/dev/preview/screens/files-screen";

export default async function FilesPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ folder?: string }>;
}) {
  const { folder } = await searchParams;
  return <FilesPreviewScreen which={folder ? "folder" : "top"} />;
}
