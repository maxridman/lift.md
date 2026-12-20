import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../tests/utils/render";
import { dropFiles } from "../../../tests/utils/drop-files";
import { FileList, MediaGallery } from "./file-list";
import { FileUploader } from "./file-uploader";
import { formatBytes } from "./format-bytes";
import { runUpload, UploadError, type UploadTransport } from "./upload-client";

/** A transport whose steps the test controls. */
function fakeTransport(overrides: Partial<UploadTransport> = {}) {
  let n = 0;
  const transport: UploadTransport & { puts: string[] } = {
    puts: [],
    sha256: vi.fn(async () => "a".repeat(64)),
    begin: vi.fn(async () => {
      n += 1;
      return {
        fileId: `file-${n}`,
        uploadUrl: `https://s3.test/u${n}`,
        headers: { "Content-Type": "image/png" },
      };
    }),
    async put(url, _file, _headers, onProgress) {
      transport.puts.push(url);
      onProgress(0.5);
      onProgress(1);
    },
    complete: vi.fn(async () => ({ status: "pending" as const })),
    status: vi.fn(async () => ({ status: "verified" as const })),
    wait: vi.fn(async () => undefined),
    ...overrides,
  };
  return transport;
}

const photo = (name = "cabina.png", size = 2048) =>
  new File([new Uint8Array(size)], name, { type: "image/png" });

describe("runUpload", () => {
  const events = { onBegun: vi.fn(), onProgress: vi.fn(), onChecking: vi.fn() };

  it("hashes, begins, PUTs with the signed headers, completes and polls to verified", async () => {
    const transport = fakeTransport();
    const result = await runUpload(
      transport,
      photo(),
      "servicing.media",
      events,
      new AbortController().signal,
    );
    expect(result).toEqual({ fileId: "file-1", status: "verified" });
    expect(transport.begin).toHaveBeenCalledWith(
      {
        purpose: "servicing.media",
        originalName: "cabina.png",
        sizeBytes: 2048,
        sha256: "a".repeat(64),
      },
      expect.any(AbortSignal),
    );
    expect(transport.puts).toEqual(["https://s3.test/u1"]);
    expect(events.onChecking).toHaveBeenCalled();
  });

  it("reports a rejected check and keeps a slow one as pending", async () => {
    await expect(
      runUpload(
        fakeTransport({ status: vi.fn(async () => ({ status: "rejected" as const })) }),
        photo(),
        "servicing.media",
        events,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ problem: { code: "upload_rejected" } });
    const slow = fakeTransport({ status: vi.fn(async () => ({ status: "pending" as const })) });
    expect(
      await runUpload(slow, photo(), "servicing.media", events, new AbortController().signal),
    ).toEqual({
      fileId: "file-1",
      status: "pending",
    });
    expect(slow.status).toHaveBeenCalledTimes(60);
  });
});

describe("FileUploader", () => {
  it("uploads picked files and gives the form their ids", async () => {
    const onChange = vi.fn();
    renderWithIntl(
      <FileUploader
        purpose="servicing.media"
        accept="image/*"
        label="Photos"
        onChange={onChange}
        transport={fakeTransport()}
        camera
      />,
    );
    expect(screen.getByRole("button", { name: "Camera" })).toBeInTheDocument();
    await userEvent.upload(screen.getByTestId("file-uploader-input"), [
      photo("a.png"),
      photo("b.png", 3 * 1024 * 1024),
    ]);
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({
        fileIds: ["file-1", "file-2"],
        busy: false,
        failed: 0,
      }),
    );
    expect(screen.getByText("3.0 MB · Ready")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Remove a.png" }));
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({ fileIds: ["file-2"], busy: false, failed: 0 }),
    );
  });

  it("shows why a file failed, and retries it", async () => {
    const onChange = vi.fn();
    let fail = true;
    const transport = fakeTransport({
      begin: vi.fn(async () => {
        if (fail) throw new UploadError({ status: 413, code: "upload_too_large" });
        return { fileId: "file-9", uploadUrl: "https://s3.test/u9", headers: {} };
      }),
    });
    renderWithIntl(
      <FileUploader
        purpose="servicing.media"
        accept="video/*"
        label="Video"
        onChange={onChange}
        transport={transport}
      />,
    );
    await userEvent.upload(
      screen.getByTestId("file-uploader-input"),
      new File([new Uint8Array(10)], "big.mp4", { type: "video/mp4" }),
    );
    expect(
      await screen.findByText(/photos and PDF up to 20 MB, videos up to 200 MB/),
    ).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith({ fileIds: [], busy: false, failed: 1 });
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try big.mp4 again" }));
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({ fileIds: ["file-9"], busy: false, failed: 0 }),
    );
  });

  it("is busy while a file uploads, with a progress bar", async () => {
    const onChange = vi.fn();
    let release!: () => void;
    const transport = fakeTransport({
      put: (_url, _file, _headers, onProgress) =>
        new Promise<void>((resolve) => {
          onProgress(0.4);
          release = resolve;
        }),
    });
    renderWithIntl(
      <FileUploader
        purpose="servicing.media"
        accept="image/*"
        label="Photos"
        onChange={onChange}
        transport={transport}
      />,
    );
    await userEvent.upload(screen.getByTestId("file-uploader-input"), photo());
    const bar = await screen.findByRole("progressbar", { name: "Uploading cabina.png" });
    await waitFor(() => expect(bar).toHaveAttribute("aria-valuenow", "40"));
    expect(onChange).toHaveBeenLastCalledWith({ fileIds: [], busy: true, failed: 0 });
    await act(async () => release());
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({ fileIds: ["file-1"], busy: false, failed: 0 }),
    );
  });

  it("stops a removed upload before it reaches the storage", async () => {
    let releaseHash!: () => void;
    const transport = fakeTransport({
      sha256: () => new Promise<string>((resolve) => (releaseHash = () => resolve("a".repeat(64)))),
    });
    const onChange = vi.fn();
    renderWithIntl(
      <FileUploader
        purpose="servicing.media"
        accept="image/*"
        label="Photos"
        onChange={onChange}
        transport={transport}
      />,
    );
    await userEvent.upload(screen.getByTestId("file-uploader-input"), photo());
    await userEvent.click(await screen.findByRole("button", { name: "Remove cabina.png" }));
    await act(async () => releaseHash());
    expect(transport.begin).not.toHaveBeenCalled();
    expect(transport.puts).toEqual([]);
  });

  it("uploads files handed over when it opens", async () => {
    const onChange = vi.fn();
    renderWithIntl(
      <FileUploader
        purpose="servicing.media"
        accept="image/*"
        label="Photos"
        onChange={onChange}
        transport={fakeTransport()}
        initialFiles={[photo("voice.m4a")]}
      />,
    );
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({ fileIds: ["file-1"], busy: false, failed: 0 }),
    );
    expect(screen.getByText("voice.m4a")).toBeInTheDocument();
  });

  it("hides the picker when told, listing only the handed-over files", async () => {
    const onChange = vi.fn();
    renderWithIntl(
      <FileUploader
        purpose="servicing.media"
        accept="image/*"
        label="Attached"
        picker={false}
        onChange={onChange}
        transport={fakeTransport()}
        initialFiles={[photo("shot.jpg")]}
      />,
    );
    expect(screen.queryByRole("button", { name: "Add files" })).toBeNull();
    expect(screen.queryByTestId("file-uploader-input")).toBeNull();
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({ fileIds: ["file-1"], busy: false, failed: 0 }),
    );
    expect(screen.getByText("shot.jpg")).toBeInTheDocument();
  });

  it("stops at maxFiles", async () => {
    renderWithIntl(
      <FileUploader
        purpose="servicing.media"
        accept="image/*"
        label="Photos"
        onChange={vi.fn()}
        transport={fakeTransport()}
        maxFiles={1}
      />,
    );
    await userEvent.upload(screen.getByTestId("file-uploader-input"), [
      photo("a.png"),
      photo("b.png"),
    ]);
    expect(await screen.findByText("a.png")).toBeInTheDocument();
    expect(screen.queryByText("b.png")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add files" })).toBeDisabled();
  });

  it("takes files dropped on it when droppable, and skips dropped folders", async () => {
    const onChange = vi.fn();
    renderWithIntl(
      <FileUploader
        purpose="files.private"
        accept="image/*"
        label="Files"
        droppable
        onChange={onChange}
        transport={fakeTransport()}
      />,
    );
    expect(screen.getByText("or drop files here")).toBeInTheDocument();
    const zone = document.querySelector("[data-slot=file-uploader]")!;
    dropFiles(zone, [photo("dropped.png")], { folders: ["Acte"] });
    expect(await screen.findByText("dropped.png")).toBeInTheDocument();
    expect(screen.queryByText("Acte")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({ fileIds: ["file-1"], busy: false, failed: 0 }),
    );
  });
});

describe("FileList and MediaGallery", () => {
  const files = [
    { id: "f1", name: "cabina.jpg", mimeType: "image/jpeg", sizeBytes: 900_000 },
    { id: "f2", name: "usa.mp4", mimeType: "video/mp4" },
    { id: "f3", name: "act.pdf", mimeType: "application/pdf", sizeBytes: 2048 },
  ];

  it("links every file through the permission-checked download route", () => {
    renderWithIntl(<FileList files={files} />);
    expect(screen.getByRole("link", { name: /cabina\.jpg/ })).toHaveAttribute(
      "href",
      "/api/v1/files/f1",
    );
    expect(screen.getByText("879 KB")).toBeInTheDocument();
  });

  it("shows photos as images, videos as players and PDFs as named tiles", () => {
    const { container } = renderWithIntl(<MediaGallery files={files} />);
    expect(screen.getByRole("img", { name: "cabina.jpg" })).toHaveAttribute(
      "src",
      "/api/v1/files/f1",
    );
    // The video tile is a still preview; it plays in the viewer.
    expect(container.querySelector("video")).toHaveAttribute("src", "/api/v1/files/f2");
    expect(screen.getByRole("link", { name: "act.pdf" })).toHaveAttribute(
      "href",
      "/api/v1/files/f3",
    );
  });

  it("opens photos and videos in an in-page viewer, not a new tab", async () => {
    const user = userEvent.setup();
    renderWithIntl(<MediaGallery files={files} />);
    expect(document.querySelector("a[target='_blank'][href='/api/v1/files/f1']")).toBeNull();
    await user.click(screen.getByRole("button", { name: "View cabina.jpg" }));
    const viewer = await screen.findByRole("dialog", { name: "cabina.jpg" });
    expect(within(viewer).getByRole("img", { name: "cabina.jpg" })).toHaveAttribute(
      "src",
      "/api/v1/files/f1",
    );
    expect(within(viewer).getByText("1 of 2")).toBeInTheDocument();
    // Next goes to the video, which plays inside the viewer.
    await user.click(within(viewer).getByRole("button", { name: "Next" }));
    const video = await screen.findByRole("dialog", { name: "usa.mp4" });
    expect(video.querySelector("video")).toHaveAttribute("src", "/api/v1/files/f2");
    expect(within(video).getByText("2 of 2")).toBeInTheDocument();
    // Arrow keys move too, and wrap around.
    await user.keyboard("{ArrowRight}");
    expect(await screen.findByRole("dialog", { name: "cabina.jpg" })).toBeInTheDocument();
    await user.keyboard("{ArrowLeft}");
    expect(await screen.findByRole("dialog", { name: "usa.mp4" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("dialog")).getByRole("link", { name: "Open original" }),
    ).toHaveAttribute("href", "/api/v1/files/f2");
  });

  it("shows small thumbnails in compact size", () => {
    const { container } = renderWithIntl(<MediaGallery files={files} size="sm" />);
    expect(container.querySelector("[data-slot='media-gallery']")).toHaveAttribute(
      "data-size",
      "sm",
    );
    expect(screen.getByRole("button", { name: "View usa.mp4" })).toBeInTheDocument();
  });

  it("plays voice notes inline, above the photo tiles", () => {
    const { container } = renderWithIntl(
      <MediaGallery
        files={[...files, { id: "f4", name: "voice-20261214-101500.m4a", mimeType: "audio/mp4" }]}
      />,
    );
    const audio = container.querySelector("audio");
    expect(audio).toHaveAttribute("src", "/api/v1/files/f4");
    expect(audio).toHaveAttribute("controls");
    expect(screen.getByLabelText("Play voice-20261214-101500.m4a")).toBe(audio);
    expect(screen.getByRole("img", { name: "cabina.jpg" })).toBeInTheDocument();
  });

  it("shows a voice note's transcript under its player", () => {
    renderWithIntl(
      <MediaGallery
        files={[
          { id: "f5", name: "voice.m4a", mimeType: "audio/mp4", transcript: "Ușa nu se închide." },
        ]}
      />,
    );
    expect(screen.getByText("Transcript")).toBeInTheDocument();
    expect(screen.getByText("Ușa nu se închide.")).toBeInTheDocument();
  });

  it("says when there are no files", () => {
    renderWithIntl(<MediaGallery files={[]} />);
    expect(screen.getByText("No files")).toBeInTheDocument();
  });

  it("formats sizes", () => {
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(150 * 1024 * 1024)).toBe("150 MB");
  });
});

describe("FilePicker", () => {
  it("labels the input, shows the chosen name and the caller's error", async () => {
    const { FilePicker } = await import("./file-picker");
    const onPick = vi.fn();
    const { rerender } = renderWithIntl(
      <FilePicker
        label="Statement"
        accept=".xml"
        file={null}
        onPick={onPick}
        chooseLabel="Choose"
        noFileLabel="No file"
      />,
    );
    const input = screen.getByLabelText(/Statement/);
    expect(input).toHaveAttribute("accept", ".xml");
    expect(screen.getByText("No file")).toBeInTheDocument();
    const file = new File(["<x/>"], "week.xml", { type: "application/xml" });
    await userEvent.upload(input, file);
    expect(onPick).toHaveBeenCalledWith(file);
    rerender(
      <FilePicker
        label="Statement"
        accept=".xml"
        file={file}
        onPick={onPick}
        error="Too large"
        chooseLabel="Choose"
        noFileLabel="No file"
      />,
    );
    expect(screen.getByText("week.xml")).toBeInTheDocument();
    expect(screen.getByText("Too large")).toBeInTheDocument();
  });
});
