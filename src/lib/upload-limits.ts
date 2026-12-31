/**
 * The largest file a page can send to a server action. Vercel cuts requests
 * off at about 4.5 MB before our code runs, so a bigger limit here would only
 * turn into an upload that never finishes. Photos are shrunk in the browser
 * to well under this; videos can't be.
 */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export const VIDEO_TYPES = ["video/mp4", "video/quicktime"] as const;

const includes = (types: readonly string[], type: string) => types.includes(type);
export const isPhotoType = (type: string) => includes(PHOTO_TYPES, type);
export const isVideoType = (type: string) => includes(VIDEO_TYPES, type);
