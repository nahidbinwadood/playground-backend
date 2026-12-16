import { deleteImageFromCloudinary } from '../../config/cloudinary.config';
import { AppError } from '../../errorHelpers/appError';
import { generateSlug } from '../../utils/generateSlug';
import { CategoryServices } from '../category/category.service';
import { IBlog, BlogQueryOptions, PaginatedBlogs } from './blog.interface';
import { Blog } from './blog.model';
import httpStatusCode from 'http-status-codes';

// get all blogs ==>
// Drafts used to leak onto public pages because there was no isPublished filter.
// The admin variant (drafts included) is exposed separately at GET /blogs/all.
// Now returns a paginated envelope (docs + meta) so the frontend can render
// prev/next page controls and a result counter.
const getAllBlogs = async ({
  includeDrafts = false,
}: {
  includeDrafts?: boolean;
}) => {
  // Legacy callers still pass only includeDrafts — return the full list for
  // backwards compatibility until every consumer switches to the paginated
  // overload below.
  const filter: Record<string, unknown> = { isDeleted: { $ne: true } };

  if (!includeDrafts) {
    filter.isPublished = true;
  }

  const response = await Blog.find(filter).sort({ createdAt: -1 });

  return response;
};

// paginated listing with optional search (title + excerpt) and category filter.
// The category param is a Category _id; when omitted the filter is "all categories".
// When a category is supplied it is verified to exist first so an invalid id never
// silently returns an empty page.
const getAllBlogsPaginated = async ({
  page = 1,
  limit = 10,
  search,
  category,
  includeDrafts = false,
}: BlogQueryOptions): Promise<PaginatedBlogs> => {
  const filter: Record<string, unknown> = { isDeleted: { $ne: true } };

  if (!includeDrafts) {
    filter.isPublished = true;
  }

  // category must resolve to a real document before we count on it
  if (category) {
    await CategoryServices.assertCategoryExists(category);
    filter.category = category;
  }

  // text search across title + excerpt (case-insensitive substring)
  if (search && search.trim()) {
    const q = search.trim();
    filter.$or = [
      { title: { $regex: q, $options: 'i' } },
      { excerpt: { $regex: q, $options: 'i' } },
    ];
  }

  const limitNum = Math.max(1, Math.min(100, limit)); // clamp 1..100
  const pageNum = Math.max(1, page);
  const skip = (pageNum - 1) * limitNum;

  const [docs, totalDocs] = await Promise.all([
    Blog.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    Blog.countDocuments(filter),
  ]);

  const totalPages = Math.ceil(totalDocs / limitNum) || 1;
  const hasPrevPage = pageNum > 1;
  const hasNextPage = pageNum < totalPages;

  return {
    docs,
    totalDocs,
    limit: limitNum,
    page: pageNum,
    totalPages,
    pagingCounter: totalDocs - skip,
    hasPrevPage,
    hasNextPage,
    prevPage: hasPrevPage ? pageNum - 1 : null,
    nextPage: hasNextPage ? pageNum + 1 : null,
  };
};

// get all blogs==>
// Public by default: a draft (or deleted post) answers 404 exactly like a
// missing slug. The admin edit page passes includeDrafts via GET /blogs/all/:slug.
const getSingleBlog = async (
  slug: string,
  { includeDrafts = false }: { includeDrafts?: boolean } = {}
) => {
  const filter: Record<string, unknown> = { slug, isDeleted: { $ne: true } };
  if (!includeDrafts) {
    filter.isPublished = true;
  }
  const response = await Blog.findOne(filter);
  if (response) {
    return response;
  }

  throw new AppError(httpStatusCode.NOT_FOUND, 'Invalid Slug Provided');
};

// create blogs==>
const createBlog = async (payload: Partial<IBlog>) => {
  // a category reference is only worth storing if it resolves ==>
  await CategoryServices.assertCategoryExists(payload.category);

  // if the status is draft then is publish will be false otherwise true==>
  if (payload.status) {
    payload.isPublished = Boolean(payload.status === 'PUBLISHED');
  }
  const response = await Blog.create(payload);

  return response;
};

// update blog==>
const updateBlog = async (_id: string, payload: Partial<IBlog>) => {
  const session = await Blog.startSession();
  session.startTransaction();

  try {
    // throw error if the blog does not exist==>
    const isExist = await Blog.findById(_id);
    if (!isExist) {
      throw new AppError(httpStatusCode.BAD_REQUEST, 'Blog does not exist');
    }

    // only when the payload carries one — otherwise a title-only edit would
    // clear the topic
    await CategoryServices.assertCategoryExists(payload.category);

    // modify the slug==>
    if (payload.title) {
      payload.slug = generateSlug(payload.title);

      // throw error if the slug already exists==>
      const isExistSameSlug = await Blog.findOne({ slug: payload.slug });
      if (isExistSameSlug && isExistSameSlug?.id !== isExist.id) {
        throw new AppError(
          httpStatusCode.BAD_REQUEST,
          'Another blog exists with the same title'
        );
      }
    }

    // if the status is draft then is publish will be false otherwise true==>
    if (payload.status) {
      payload.isPublished = Boolean(payload.status === 'PUBLISHED');
    }

    const hasExplicitTimestamp =
      payload.createdAt !== undefined || payload.updatedAt !== undefined;

    // single-doc update is atomic in mongo — no transaction needed.
    // createdAt is immutable and updatedAt is rewritten to now unless
    // timestamps are skipped. An explicit date must be stored as sent.
    const response = await Blog.findOneAndUpdate(
      { _id },
      { ...payload },
      {
        returnDocument: 'after',
        runValidators: true,
        session,
        ...(hasExplicitTimestamp
          ? { timestamps: false, overwriteImmutable: true }
          : {}),
      }
    );

    // delete the previous image AFTER the db update — best-effort,
    if (payload.coverImage && payload.deleteImageUrl) {
      console.log(isExist.coverImage, payload.deleteImageUrl);
      // throw error if the delete image url is invalid==>
      if (payload.deleteImageUrl !== isExist.coverImage) {
        throw new AppError(
          httpStatusCode.BAD_REQUEST,
          'Invalid Delete Image URL Provided'
        );
      }

      try {
        await deleteImageFromCloudinary(payload.deleteImageUrl);
      } catch (error) {
        console.log('Failed to delete old cover image:', error);
      }
    }

    await session.commitTransaction();
    session.endSession();
    return response;
  } catch (error: any) {
    await session.abortTransaction();
    session.endSession();
    throw new AppError(
      httpStatusCode.BAD_REQUEST,
      error?.message || 'Failed to update the blog'
    );
  }
};

// delete blog==>
const deleteBlog = async (id: string) => {
  const session = await Blog.startSession();
  session.startTransaction();
  try {
    const isExist = await Blog.findById(id);
    // throw error if the blog does not exist==>
    if (!isExist) {
      throw new AppError(httpStatusCode.NOT_FOUND, 'Blog not found');
    }
    const response = await Blog.findByIdAndDelete(id);

    // delete the cover image from cloudinary after delete==>
    if (isExist?.coverImage) {
      await deleteImageFromCloudinary(isExist.coverImage);
    }

    await session.commitTransaction();
    session.endSession();
    return response;
  } catch (error: any) {
    await session.abortTransaction();
    session.endSession();
    throw new AppError(
      httpStatusCode.BAD_REQUEST,
      error?.message || 'Failed to delete the blog'
    );
  }
};

export const BlogServices = {
  getAllBlogs,
  getAllBlogsPaginated,
  createBlog,
  updateBlog,
  deleteBlog,
  getSingleBlog,
};