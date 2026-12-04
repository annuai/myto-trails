// Hands the browser a GPX file to save.

export function downloadGpx(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/gpx+xml" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Not at once: some browsers read the address after the click returns, and would save nothing.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
