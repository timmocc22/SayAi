export function fileUrl(rel?: string | null): string {
  if (!rel) return "";
  return `/files/${rel.split("/").map(encodeURIComponent).join("/")}`;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
