import { AppError } from '../../errorHelpers/appError';
import { IUser } from '../user/user.interface';
import { User } from '../user/user.model';
import httpStatusCode from 'http-status-codes';
import bcrypt from 'bcryptjs';
import { createNewAccessToken, generateToken } from '../../utils/jwt';
import { envVars } from '../../config/env';
import {
  LOGIN_LOCK_WINDOW_SECONDS,
  LoginAttempt,
  MAX_FAILED_LOGINS,
} from './auth.model';

// bcrypt.compare rejects with "Illegal arguments: string, undefined" when the
// stored hash is missing. password is optional on the user schema, so a
// missing hash is a mismatch: login and change-password answer the same way
// they do for a wrong password, instead of returning 500.
const passwordsMatch = async (
  plain: unknown,
  hash: unknown
): Promise<boolean> => {
  if (typeof plain !== 'string' || typeof hash !== 'string') {
    return false;
  }

  return bcrypt.compare(plain, hash);
};

// create user==>
const createUser = async (payload: Partial<IUser>) => {
  const isExist = await User.findOne({ email: payload.email });
  // throw error if the user exists==>
  if (isExist) {
    throw new AppError(
      httpStatusCode.BAD_REQUEST,
      'User already exist with this email'
    );
  }

  // hash the password
  payload.password = await bcrypt.hash(
    payload.password as string,
    Number(envVars.BCRYPT_SALT_ROUND)
  );

  // create user==>
  const user = await User.create({ ...payload });

  const { password, ...rest } = user?.toObject();
  return rest;
};

// login user==>
const loginUser = async (payload: Partial<IUser>) => {
  const attemptEmail = String(payload.email ?? '').toLowerCase().trim();

  // lockout: too many recent failures for this email ==>
  const recentFailures = await LoginAttempt.countDocuments({
    email: attemptEmail,
    createdAt: { $gt: new Date(Date.now() - LOGIN_LOCK_WINDOW_SECONDS * 1000) },
  });
  if (recentFailures >= MAX_FAILED_LOGINS) {
    throw new AppError(
      httpStatusCode.TOO_MANY_REQUESTS,
      'Too many failed attempts. Try again in 15 minutes.'
    );
  }

  const isExist = await User.findOne({ email: payload.email });

  const passwordMatch = await passwordsMatch(payload.password, isExist?.password);

  // Unknown email and wrong password get the same answer, so the login form
  // cannot be used to discover which emails have accounts ==>
  if (!isExist || !passwordMatch) {
    await LoginAttempt.create({ email: attemptEmail });
    throw new AppError(
      httpStatusCode.BAD_REQUEST,
      'The email or password doesn’t seem right. Please double-check and try again 🔁'
    );
  }

  await LoginAttempt.deleteMany({ email: attemptEmail });

  const { password, ...rest } = isExist.toObject();

  const userTokens = generateToken(isExist);

  return {
    ...rest,
    tokens: {
      accessToken: userTokens?.accessToken,
      refreshToken: userTokens?.refreshToken,
    },
  };
};

// get profile==>
const getProfile = async (email: string) => {
  const isExist = await User.findOne({ email });

  // throw the error if the user not found==>
  if (!isExist) {
    throw new AppError(httpStatusCode.NOT_FOUND, 'User not found');
  }

  const { password, ...rest } = isExist.toObject();

  return {
    ...rest,
  };
};

// update profile==>
const updateProfile = async (userId: string, payload: Partial<IUser>) => {
  const response = await User.findByIdAndUpdate(userId, payload, {
    returnDocument: 'after',
  });

  if (response) {
    const { password, ...updatedResponse } = response.toObject();
    return updatedResponse;
  }
};

// change password==>
const changePassword = async (payload: {
  email: string;
  oldPassword: string;
  newPassword: string;
}) => {
  const isExist = await User.findOne({ email: payload.email });

  // throw the error if the user not found==>
  if (!isExist) {
    throw new AppError(httpStatusCode.NOT_FOUND, 'User not found');
  }

  const userData = isExist?.toObject();

  const isPasswordMatched = await passwordsMatch(
    payload.oldPassword,
    userData.password
  );

  // throw error if the old password doest not match==>
  if (!isPasswordMatched) {
    throw new AppError(
      httpStatusCode.BAD_REQUEST,
      'Your old password is incorrect'
    );
  }

  const isNewPasswordIsSameAsOldPassword = await passwordsMatch(
    payload.newPassword,
    userData?.password
  );
  //throw error if new password and old password is same==>
  if (isNewPasswordIsSameAsOldPassword) {
    throw new AppError(
      httpStatusCode.BAD_REQUEST,
      'New Password cannot be same as the old password'
    );
  }

  // hash the password==>
  const updatedPassword = await bcrypt.hash(
    payload.newPassword,
    Number(envVars.BCRYPT_SALT_ROUND)
  );

  // update the password==>
  const response = await User.findOneAndUpdate(
    { email: payload.email },
    { password: updatedPassword },
    { returnDocument: 'after' }
  );

  if (response) {
    const { password, ...updatedResponse } = response?.toObject();
    return updatedResponse;
  }
};

// refresh tokens ==>
// createNewAccessToken used to be dead code — nothing called it, so sessions
// died silently when the access token expired. This is its only consumer.
const refreshToken = async (refreshToken: string) => {
  return await createNewAccessToken(refreshToken);
};

export const AuthServices = {
  createUser,
  loginUser,
  getProfile,
  changePassword,
  updateProfile,
  refreshToken,
};
