import { api } from "@/lib/api";

export type StorageEntityType = "organisation" | "org_page" | "user" | "branch" | "study_material";

export const ALLOWED_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const ALLOWED_STUDY_MATERIAL_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
] as const;
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

interface PresignedUploadResponse {
  uploadUrl: string;
  key: string;
  method: "POST" | "PUT";
  fields?: Record<string, string>;
  headers?: Record<string, string>;
  expiresIn: number;
  uploadId: string;
  publicUrl?: string;
}

export interface UploadImageOptions {
  file: File;
  entityType: StorageEntityType;
  entityId?: string;
  onProgress?: (percent: number) => void;
}

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])) {
    return "Please select a JPEG, PNG, or WebP image.";
  }
  if (file.size <= 0) {
    return "The selected file is empty.";
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return "Image must be 5 MB or smaller.";
  }
  return null;
}

function sendDirectUpload(
  presigned: PresignedUploadResponse,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(presigned.method, presigned.uploadUrl, true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(`Direct upload failed with status ${xhr.status}.`));
      }
    };

    xhr.onerror = () => {
      reject(new Error("Network error while uploading image to storage."));
    };

    if (presigned.method === "POST") {
      const formData = new FormData();
      if (presigned.fields) {
        for (const [fieldKey, fieldValue] of Object.entries(presigned.fields)) {
          formData.append(fieldKey, fieldValue);
        }
      }
      // S3 presigned POST requires the file field to be appended last.
      formData.append("file", file);
      xhr.send(formData);
      return;
    }

    if (presigned.headers) {
      for (const [headerName, headerValue] of Object.entries(presigned.headers)) {
        xhr.setRequestHeader(headerName, headerValue);
      }
    }
    xhr.send(file);
  });
}

export async function uploadImageToS3(options: UploadImageOptions): Promise<string> {
  const { file, entityType, entityId, onProgress } = options;
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const presigned = await api<PresignedUploadResponse>("storage/upload-url", {
    method: "POST",
    body: JSON.stringify({
      entityType,
      ...(entityId ? { entityId } : {}),
      fileName: file.name,
      contentType: file.type,
      fileSize: file.size,
    }),
  });

  await sendDirectUpload(presigned, file, onProgress);
  return presigned.publicUrl ?? presigned.key;
}

export function validateStudyMaterialFile(file: File): string | null {
  if (!ALLOWED_STUDY_MATERIAL_MIME_TYPES.includes(file.type as (typeof ALLOWED_STUDY_MATERIAL_MIME_TYPES)[number])) {
    return "Please select a PDF, image (JPEG, PNG, WebP), text, Word, PowerPoint, or Excel file.";
  }
  if (file.size <= 0) {
    return "The selected file is empty.";
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return "File must be 5 MB or smaller.";
  }
  return null;
}

export async function uploadStudyMaterialToS3(options: Omit<UploadImageOptions, "entityType">): Promise<string> {
  const { file, entityId, onProgress } = options;
  const validationError = validateStudyMaterialFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const presigned = await api<PresignedUploadResponse>("storage/upload-url", {
    method: "POST",
    body: JSON.stringify({
      entityType: "study_material",
      ...(entityId ? { entityId } : {}),
      fileName: file.name,
      contentType: file.type,
      fileSize: file.size,
    }),
  });

  await sendDirectUpload(presigned, file, onProgress);
  return presigned.publicUrl ?? presigned.key;
}

export async function refreshImageDownloadUrl(key: string): Promise<string> {
  const response = await api<{ downloadUrl: string }>(
    `storage/download-url?key=${encodeURIComponent(key)}`,
  );
  return response.downloadUrl;
}
