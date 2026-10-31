import { Router } from 'express';
import { BlogControllers } from './blog.controller';
import checkAuth from '../../middlewares/checkAuth';
import validateRequest from '../../middlewares/validateRequest';
import {
  createBlogValidationSchema,
  updateBlogValidationSchema,
} from './blog.validation';
import multerUpload from '../../middlewares/multer-upload';

const router = Router();

// get all blogs — public: published only ==>
// Also accepts pagination + search + category query params:
//   page, limit, search (title/excerpt substring), category (Category _id)
// When none of those are present the full published list is returned (backwards compatible).
router.get('/', BlogControllers.getAllBlogs);

// get all blogs including drafts — admin only; declared BEFORE /:slug so
// Express doesn't match the literal "all" as a slug ==>
router.get('/all', checkAuth('admin'), BlogControllers.getAllBlogsAdmin);

// get single blog including drafts — admin only (the edit page) ==>
router.get(
  '/all/:slug',
  checkAuth('admin'),
  BlogControllers.getSingleBlogAdmin
);

// get single blog — public: published only ==>
router.get('/:slug', BlogControllers.getSingleBlog);

// create blog==>
router.post(
  '/create',
  checkAuth('admin'),
  multerUpload.single('coverImage'),
  validateRequest(createBlogValidationSchema, 'coverImage'),
  BlogControllers.createBlog
);

// update blog==>
router.patch(
  '/:id',
  checkAuth('admin'),
  multerUpload.single('coverImage'),
  validateRequest(updateBlogValidationSchema, 'coverImage'),
  BlogControllers.updateBlog
);

// delete blog==>
router.delete('/:id', checkAuth('admin'), BlogControllers.deleteBlog);

export const BlogRoutes = router;
