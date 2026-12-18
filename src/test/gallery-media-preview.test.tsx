import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GalleryMediaPreview } from "@/components/admin/GalleryMediaPreview";
import { I18nProvider } from "@/lib/i18n";

const mocks = vi.hoisted(() => ({
  apiSignStorageObject: vi.fn(),
  independentApiEnabled: vi.fn(() => true),
}));

vi.mock("@/lib/api/config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/config")>()),
  independentApiEnabled: mocks.independentApiEnabled,
}));

vi.mock("@/lib/api/contracts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/contracts")>()),
  apiSignStorageObject: mocks.apiSignStorageObject,
}));

const objectId = "123e4567-e89b-12d3-a456-426614174000";
const signedPath = `/api/storage/objects/${objectId}/download?exp=1893456000&sig=abc-DEF_123`;

function renderPreview(url: string, type: "image" | "video" = "image") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <GalleryMediaPreview url={url} type={type} alt="Pool" placeholderLabel="Pool photo" />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.independentApiEnabled.mockReturnValue(true);
  mocks.apiSignStorageObject.mockResolvedValue(signedPath);
});

afterEach(() => {
  cleanup();
});

describe("GalleryMediaPreview", () => {
  it("resolves a storage:// image reference to a signed URL", async () => {
    renderPreview(`storage://${objectId}`);
    const img = await screen.findByRole("img", { name: "Pool" });
    await waitFor(() => expect(img.getAttribute("src")).toBe(signedPath));
    expect(mocks.apiSignStorageObject).toHaveBeenCalledWith(objectId);
  });

  it("resolves a storage:// video reference to a signed URL", async () => {
    const { container } = renderPreview(`storage://${objectId}`, "video");
    await waitFor(() =>
      expect(container.querySelector("video")?.getAttribute("src")).toBe(signedPath),
    );
  });

  it("renders plain https URLs directly without signing", async () => {
    renderPreview("https://example.com/pool.jpg");
    const img = await screen.findByRole("img", { name: "Pool" });
    expect(img.getAttribute("src")).toBe("https://example.com/pool.jpg");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("decoding")).toBe("async");
    expect(mocks.apiSignStorageObject).not.toHaveBeenCalled();
  });

  it("shows the placeholder instead of a broken image when signing fails", async () => {
    mocks.apiSignStorageObject.mockRejectedValue(new Error("forbidden"));
    const { container } = renderPreview(`storage://${objectId}`);
    await waitFor(() => expect(mocks.apiSignStorageObject).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelector("img")).toBeNull());
    expect(screen.getByText("Pool photo")).toBeTruthy();
  });

  it("shows placeholder for bare test text and failed image loads", async () => {
    const first = renderPreview("test");
    expect(first.container.querySelector("img")).toBeNull();
    expect(screen.getByText("Pool photo")).toBeTruthy();
    cleanup();
    renderPreview("https://example.com/missing.jpg");
    fireEvent.error(await screen.findByRole("img", { name: "Pool" }));
    await waitFor(() => expect(screen.queryByRole("img", { name: "Pool" })).toBeNull());
    expect(screen.getByText("Pool photo")).toBeTruthy();
  });

  it("does not call the signing endpoint in legacy mode", async () => {
    mocks.independentApiEnabled.mockReturnValue(false);
    const { container } = renderPreview(`storage://${objectId}`);
    expect(container.querySelector("img")).toBeNull();
    expect(mocks.apiSignStorageObject).not.toHaveBeenCalled();
    expect(screen.getByText("Pool photo")).toBeTruthy();
  });
});
