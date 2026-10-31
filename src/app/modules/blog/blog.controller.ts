import { NextFunction, Request, Response } from 'express';
import catchAsync from '../../utils/catchAsync';
import { BlogServices } from './blog.service';
import sendResponse from '../../utils/sendResponse';
import httpStatusCode from 'http-status-codes';
import { AppError } from '../../errorHelpers/appError';
import { isValidObjectId, mongo } from 'mongoose';

// get all blogs — public: published only ==>
// When pagination/search/category query params are present the response is the
// paginated envelope ({ docs, totalDocs, limit, page, totalPages, ... });
// otherwise the full published list is returned for backwards compatibility.
const getAllBlogs = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const page = parseInt(req.query.page as string, 10);
    const limit = parseInt(req.query.limit as string, 10);
    const search = (req.query.search as string) || undefined;
    const category = (req.query.category as string) || undefined;

    const wantsPagination = !!(page && !isNaN(page)) || !!(limit && !isNaN(limit)) || search || category;

    if (wantsPagination) {
      const response = await BlogServices.getAllBlogsPaginated({
        page: isNaN(page) ? 1 : page,
        limit: isNaN(limit) ? 10 : limit,
        search,
        category,
        includeDrafts: false,
      });

      sendResponse(res, {
        success: true,
        statusCode: httpStatusCode.OK,
        message: 'All Blogs Data fetched successfully',
        data: response,
      });

      return;
    }

    const response = await BlogServices.getAllBlogs({ includeDrafts: false });

    sendResponse(res, {
      success: true,
      statusCode: httpStatusCode.OK,
      message: 'All Blogs Data Fetched Successfully',
      data: response,
    });
  }
);

// get all blogs including drafts — admin table and the note form's picker ==>
// Same pagination/search/category query params as GET /blogs; drafts are included
// when any of those params are present (envelope) or the full list otherwise.
const getAllBlogsAdmin = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const page = parseInt(req.query.page as string, 10);
    const limit = parseInt(req.query.limit as string, 10);
    const search = (req.query.search as string) || undefined;
    const category = (req.query.category as string) || undefined;

    const wantsPagination = !!(page && !isNaN(page)) || !!(limit && !isNaN(limit)) || search || category;

    if (wantsPagination) {
      const response = await BlogServices.getAllBlogsPaginated({
        page: isNaN(page) ? 1 : page,
        limit: isNaN(limit) ? 10 : limit,
        search,
        category,
        includeDrafts: true,
      });

      sendResponse(res, {
        success: true,
        statusCode: httpStatusCode.OK,
        message: 'All Blogs With Drafts Fetched Successfully',
        data: response,
      });

      return;
    }

    const response = await BlogServices.getAllBlogs({ includeDrafts: true });

    sendResponse(res, {
      success: true,
      statusCode: httpStatusCode.OK,
      message: 'All Blogs With Drafts Fetched Successfully',
      data: response,
    });
  }
);

// get single blog==>
// Same handler for the public route and the admin route; only the admin one
// (behind checkAuth('admin')) may see drafts.
const singleBlogHandler = (includeDrafts: boolean) =>
  catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const slug = Array.isArray(req.params.slug)
      ? req.params.slug[0]
      : req.params.slug;

    if (!slug) {
      throw new AppError(httpStatusCode.NOT_FOUND, 'Slug is required');
    }

    const response = await BlogServices.getSingleBlog(slug, { includeDrafts });

    sendResponse(res, {
      success: true,
      statusCode: httpStatusCode.OK,
      message: 'Blog Data Fetched Successfully',
      data: response,
    });
  });

const getSingleBlog = singleBlogHandler(false);
const getSingleBlogAdmin = singleBlogHandler(true);

// create blog==>
const createBlog = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const response = await BlogServices.createBlog(req.body);

    sendResponse(res, {
      success: true,
      statusCode: httpStatusCode.CREATED,
      message: 'Blog Created Successfully',
      data: response,
    });
  }
);

// update blog==>
const updateBlog = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const { id } = req.params;

    // if the id is not available==>
    if (!id || Array.isArray(id)) {
      throw new AppError(httpStatusCode.NOT_FOUND, 'Blog is is required');
    }

    // if the id is invalid==>
    if (!isValidObjectId(id)) {
      throw new AppError(httpStatusCode.NOT_FOUND, 'Please enter a valid id');
    }

    const response = await BlogServices.updateBlog(id, req.body);

    sendResponse(res, {
      success: true,
      statusCode: httpStatusCode.OK,
      message: 'Blog Has Been Updated Successfully',
      data: response,
    });
  }
);

// delete blog==>
const deleteBlog = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const { id } = req.params;

    // if the id is not available==>
    if (!id || Array.isArray(id)) {
      throw new AppError(httpStatusCode.NOT_FOUND, 'Blog is is required');
    }

    // if the id is invalid==>
    if (!isValidObjectId(id)) {
      throw new AppError(httpStatusCode.NOT_FOUND, 'Please enter a valid id');
    }

    const response = await BlogServices.deleteBlog(id);

    if (response) {
      sendResponse(res, {
        success: true,
        statusCode: httpStatusCode.OK,
        message: 'Blog Deleted Successfully',
      });
    }
  }
);

export const BlogControllers = {
  getAllBlogs,
  getAllBlogsAdmin,
  createBlog,
  updateBlog,
  deleteBlog,
  getSingleBlog,
  getSingleBlogAdmin,
};
