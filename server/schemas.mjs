import { z } from 'zod';

// ---------------------------------------------------------------------------
// Auth schemas
// ---------------------------------------------------------------------------

export const authCredentialsSchema = z
  .object({
    account: z.string().min(1),
    password: z.string().min(1),
    degree: z.string().min(1),
    displayName: z.string().optional(),
    mode: z.string().optional(),
  })
  .passthrough();

export const professorApplicationSchema = z
  .object({
    name: z.string().min(1),
    email: z.string().min(1),
    focus: z.string().min(1),
    institution: z.string().optional(),
  })
  .passthrough();

// ---------------------------------------------------------------------------
// Settings flows — change-password & delete-account
// ---------------------------------------------------------------------------

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(6),
  })
  .passthrough();

export const deleteAccountSchema = z
  .object({
    confirmText: z.string().min(1),
  })
  .passthrough();

// ---------------------------------------------------------------------------
// Profile schema — matches ProfileState in src/types/app.ts
// ---------------------------------------------------------------------------

export const profileSchema = z
  .object({
    name: z.string(),
    role: z.string(),
    bio: z.string(),
    email: z.string(),
    location: z.string(),
  })
  .passthrough();

// ---------------------------------------------------------------------------
// Course runtime PUT payload
// ---------------------------------------------------------------------------

const courseRuntimeStateSchema = z
  .object({
    currentLessonId: z.union([z.string(), z.null()]).optional(),
    completedLessonIds: z.array(z.string()).optional(),
    viewedMaterialIds: z.array(z.string()).optional(),
    lastStudiedAt: z.union([z.string(), z.null()]).optional(),
    lastOpenedTab: z.string().optional(),
  })
  .passthrough();

export const courseRuntimePutSchema = z
  .object({
    courseId: z.string().optional(),
    source: z.string().optional(),
    runtime: courseRuntimeStateSchema,
  })
  .passthrough();

// ---------------------------------------------------------------------------
// Library runtime PUT payload
// ---------------------------------------------------------------------------

const libraryRuntimeStateSchema = z
  .object({
    favorite: z.boolean().optional(),
    viewed: z.boolean().optional(),
    progressPercent: z.number().optional(),
    downloaded: z.boolean().optional(),
    lastViewedAt: z.union([z.string(), z.null()]).optional(),
  })
  .passthrough();

export const libraryRuntimePutSchema = z
  .object({
    resourceId: z.string().optional(),
    source: z.string().optional(),
    runtime: libraryRuntimeStateSchema,
  })
  .passthrough();

// ---------------------------------------------------------------------------
// Prayer request schemas — POST /prayer/requests
// ---------------------------------------------------------------------------

export const prayerRequestCreateSchema = z
  .object({
    topic: z.string().trim().min(1).max(30),
    title: z.string().trim().min(1).max(100),
    body: z.string().trim().min(1).max(2000),
    anonymous: z.boolean().optional(),
  })
  .passthrough();

// ---------------------------------------------------------------------------
// Community post schemas — POST /posts and POST /posts/:id/comments
// ---------------------------------------------------------------------------

export const postCreateSchema = z
  .object({
    content: z.string().trim().min(1).max(1500),
    badge: z.string().trim().max(40).optional(),
    courseId: z.string().trim().max(120).optional(),
    voiceRoomId: z.string().trim().max(120).optional(),
    voiceRoomTitle: z.string().trim().max(200).optional(),
  })
  .passthrough();

export const postCommentCreateSchema = z
  .object({
    content: z.string().trim().min(1).max(500),
  })
  .passthrough();

// ---------------------------------------------------------------------------
// Sync snapshot PUT payload
// ---------------------------------------------------------------------------

// Permissive snapshot schema — the server normalizes it via lib/snapshot.mjs.
// We accept any superset of the AppDomainSnapshot shape from src/types/app.ts
// and let the normalizer drop what we can't prove is valid.
export const snapshotPutSchema = z
  .object({
    version: z.union([z.literal(1), z.number()]).optional(),
    authSession: z
      .union([
        z.null(),
        z
          .object({
            account: z.string(),
            role: z.string().optional(),
            degree: z.string().optional(),
            lastAuthenticatedAt: z.string().optional(),
            expiresAt: z.union([z.string(), z.null()]).optional(),
          })
          .passthrough(),
      ])
      .optional(),
    profile: profileSchema.optional(),
    courseRuntime: z.record(z.string(), z.unknown()).optional(),
    libraryRuntime: z.record(z.string(), z.unknown()).optional(),
    posts: z.array(z.unknown()).optional(),
    conversations: z.array(z.unknown()).optional(),
    notifications: z.array(z.unknown()).optional(),
    chatMessages: z.record(z.string(), z.unknown()).optional(),
    voiceRooms: z.array(z.unknown()).optional(),
  })
  .passthrough();
