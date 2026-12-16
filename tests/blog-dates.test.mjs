import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import app from '../src/app';
import { Blog } from '../src/app/modules/blog/blog.model';
import { accessTokenFor, createCategory, createUser } from './helpers.mjs';

const ORIGINAL_CREATED_AT = new Date('2024-01-15T00:00:00.000Z');
const ORIGINAL_UPDATED_AT = new Date('2024-06-01T12:00:00.000Z');

const expectInstant = (actual, expected) => {
  expect(new Date(actual).toISOString()).toBe(new Date(expected).toISOString());
};

describe('admin blog dates', () => {
  let adminToken;
  let userToken;
  let authorId;
  let categoryId;

  beforeAll(async () => {
    const admin = await createUser({
      email: 'admin@blog-dates.test',
      role: 'admin',
    });
    await createUser({ email: 'reader@blog-dates.test' });
    const category = await createCategory('Imports');

    authorId = admin._id;
    categoryId = category._id;
    adminToken = await accessTokenFor('admin@blog-dates.test');
    userToken = await accessTokenFor('reader@blog-dates.test');
  });

  const createDatedBlog = async (title) => {
    const blog = await Blog.create({
      title,
      content: 'Imported body',
      author: authorId,
      category: categoryId,
      status: 'PUBLISHED',
      isPublished: true,
    });

    // The model will not let a create stamp these, so seed them underneath it.
    await Blog.collection.updateOne(
      { _id: blog._id },
      {
        $set: {
          createdAt: ORIGINAL_CREATED_AT,
          updatedAt: ORIGINAL_UPDATED_AT,
        },
      }
    );

    return Blog.findById(blog._id);
  };

  const patchBlog = (id, token = adminToken) =>
    request(app)
      .patch(`/api/v1/blogs/${id}`)
      .set('Authorization', `Bearer ${token}`);

  it('sets createdAt and does not bump updatedAt', async () => {
    const blog = await createDatedBlog('Backdate created');
    const createdAt = '2016-11-12T00:00:00.000Z';

    const res = await patchBlog(blog._id).send({ createdAt });

    expect(res.status).toBe(200);
    expectInstant(res.body.data.createdAt, createdAt);
    expectInstant(res.body.data.updatedAt, ORIGINAL_UPDATED_AT);

    const stored = await Blog.findById(blog._id).lean();
    expectInstant(stored.createdAt, createdAt);
    expectInstant(stored.updatedAt, ORIGINAL_UPDATED_AT);
  });

  it('sets createdAt from a calendar date', async () => {
    const blog = await createDatedBlog('Calendar date');

    const res = await patchBlog(blog._id).send({ createdAt: '2014-08-09' });

    expect(res.status).toBe(200);
    expectInstant(res.body.data.createdAt, '2014-08-09T00:00:00.000Z');
    expectInstant(res.body.data.updatedAt, ORIGINAL_UPDATED_AT);
  });

  it('sets createdAt and updatedAt exactly, including alongside other fields', async () => {
    const blog = await createDatedBlog('Backdate both');
    const createdAt = '2018-02-03T04:05:06.000Z';
    const updatedAt = '2018-07-08T09:10:11.000Z';

    const res = await patchBlog(blog._id).send({
      createdAt,
      updatedAt,
      excerpt: 'backdated',
    });

    expect(res.status).toBe(200);
    expect(res.body.data.excerpt).toBe('backdated');
    expectInstant(res.body.data.createdAt, createdAt);
    expectInstant(res.body.data.updatedAt, updatedAt);

    const stored = await Blog.findById(blog._id).lean();
    expect(stored.excerpt).toBe('backdated');
    expectInstant(stored.createdAt, createdAt);
    expectInstant(stored.updatedAt, updatedAt);
  });

  it('sets updatedAt exactly and leaves createdAt alone', async () => {
    const blog = await createDatedBlog('Backdate updated');
    const updatedAt = '2020-01-02T03:04:05.000Z';

    const res = await patchBlog(blog._id).send({ updatedAt });

    expect(res.status).toBe(200);
    expectInstant(res.body.data.createdAt, ORIGINAL_CREATED_AT);
    expectInstant(res.body.data.updatedAt, updatedAt);

    const stored = await Blog.findById(blog._id).lean();
    expectInstant(stored.createdAt, ORIGINAL_CREATED_AT);
    expectInstant(stored.updatedAt, updatedAt);
  });

  it('sets createdAt from multipart form fields without bumping updatedAt', async () => {
    const blog = await createDatedBlog('Multipart backdate');
    const createdAt = '2015-05-06T07:08:09.000Z';

    const res = await patchBlog(blog._id)
      .field('createdAt', createdAt)
      .field('excerpt', 'multipart backdate');

    expect(res.status).toBe(200);
    expect(res.body.data.excerpt).toBe('multipart backdate');
    expectInstant(res.body.data.createdAt, createdAt);
    expectInstant(res.body.data.updatedAt, ORIGINAL_UPDATED_AT);

    const stored = await Blog.findById(blog._id).lean();
    expectInstant(stored.createdAt, createdAt);
    expectInstant(stored.updatedAt, ORIGINAL_UPDATED_AT);
  });

  it.each([
    ['createdAt', 'not-a-date', 'Invalid date'],
    ['createdAt', '2020-02-31T00:00:00.000Z', 'Invalid date'],
    ['createdAt', '', 'Invalid date'],
    ['updatedAt', 'yesterday', 'Invalid date'],
    ['createdAt', '2099-01-01T00:00:00.000Z', 'Date cannot be in the future'],
    ['updatedAt', '2099-06-01T00:00:00.000Z', 'Date cannot be in the future'],
    ['createdAt', '2099-01-01', 'Date cannot be in the future'],
  ])('rejects %s = %j (%s)', async (field, value, message) => {
    const blog = await createDatedBlog(`Reject ${field} ${value || 'empty'}`);

    const res = await patchBlog(blog._id).send({ [field]: value });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Zod Validation Error');
    expect(res.body.errors[field]).toBe(message);

    const stored = await Blog.findById(blog._id).lean();
    expectInstant(stored.createdAt, ORIGINAL_CREATED_AT);
    expectInstant(stored.updatedAt, ORIGINAL_UPDATED_AT);
  });

  it('a normal update still bumps updatedAt and keeps createdAt', async () => {
    const blog = await createDatedBlog('Ordinary edit');
    const before = Date.now();

    const res = await patchBlog(blog._id).send({ excerpt: 'edited today' });

    expect(res.status).toBe(200);
    expect(res.body.data.excerpt).toBe('edited today');
    expectInstant(res.body.data.createdAt, ORIGINAL_CREATED_AT);

    const updatedAt = new Date(res.body.data.updatedAt).getTime();
    expect(updatedAt).toBeGreaterThan(ORIGINAL_UPDATED_AT.getTime());
    expect(updatedAt).toBeGreaterThanOrEqual(before);
    expect(updatedAt).toBeLessThanOrEqual(Date.now());

    const stored = await Blog.findById(blog._id).lean();
    expectInstant(stored.createdAt, ORIGINAL_CREATED_AT);
    expect(stored.updatedAt.getTime()).toBe(updatedAt);
  });

  it('rejects a non-admin and leaves the dates unchanged', async () => {
    const blog = await createDatedBlog('Reader cannot backdate');

    const res = await patchBlog(blog._id, userToken).send({
      createdAt: '2015-01-01T00:00:00.000Z',
    });

    expect(res.status).toBe(401);

    const stored = await Blog.findById(blog._id).lean();
    expectInstant(stored.createdAt, ORIGINAL_CREATED_AT);
    expectInstant(stored.updatedAt, ORIGINAL_UPDATED_AT);
  });
});
