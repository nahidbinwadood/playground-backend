import { z } from 'zod';
import { BlogStatus } from './blog.interface';

// 24 hex chars — catches a malformed Mongo id before it reaches Mongoose, where
// it would surface as an opaque CastError
const categoryIdSchema = z
  .string('Category is required')
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid category id');

// Admins backdate bulk imports. A timezone (Z or ±hh:mm) keeps the instant
// unambiguous; a calendar date is UTC midnight. Future stamps would sort to
// the top of the public list, so they fail here with the other body checks.
const isoTimestamp = z.union([
  z.iso.datetime({ offset: true }),
  z.iso.date(),
]);

const blogTimestampSchema = z
  .string()
  .superRefine((value, ctx) => {
    const parsed = isoTimestamp.safeParse(value);
    const time = new Date(value).getTime();

    if (!parsed.success || Number.isNaN(time)) {
      ctx.addIssue({ code: 'custom', message: 'Invalid date' });
      return;
    }

    if (time > Date.now()) {
      ctx.addIssue({
        code: 'custom',
        message: 'Date cannot be in the future',
      });
    }
  })
  .transform((value) => new Date(value));

export const createBlogValidationSchema = z.object({
  title: z.string(),

  excerpt: z.string().optional(),

  content: z.string(),

  coverImage: z.string().optional(),

  status: z.enum(Object.values(BlogStatus) as [string, ...string[]]).optional(),
  category: categoryIdSchema,
  author: z.string(),
});

export const updateBlogValidationSchema = z
  .object({
    title: z.string().optional(),

    excerpt: z.string().optional(),

    content: z.string().optional(),

    coverImage: z.string().optional(),

    status: z
      .enum(Object.values(BlogStatus) as [string, ...string[]])
      .optional(),
    // omitted means "leave the category alone"
    category: categoryIdSchema.optional(),
    isPublished: z.boolean().optional(),
    deleteImageUrl: z.string().optional(),
    // omitted means "leave that timestamp alone"
    createdAt: blogTimestampSchema.optional(),
    updatedAt: blogTimestampSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.coverImage) {
      if (!data.deleteImageUrl) {
        ctx.addIssue({
          code: 'custom',
          path: ['deleteImageUrl'],
          message: 'Delete Image Url is required',
        });
      }
    }
  });
