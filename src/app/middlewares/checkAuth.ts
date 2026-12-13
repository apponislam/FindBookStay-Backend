import jwt from "jsonwebtoken";
import { Request, Response, NextFunction } from "express";
import catchAsync from "../../utils/catchAsync";
import config from "../config";
import { UserModel } from "../modules/auth/auth.model";
import { authRedis } from "../modules/auth/auth.redis";

/**
 * Middleware to extract user information from JWT token if present.
 * This will NOT throw an error if the token is missing, invalid, or revoked.
 */
const checkAuth = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    let token = req.headers.authorization;

    if (token?.startsWith("Bearer ")) token = token.slice(7);

    if (!token) {
        return next();
    }

    let decoded: jwt.JwtPayload & { _id?: string; role?: string; tokenId?: string; deviceId?: string };
    try {
        decoded = jwt.verify(token, config.jwt_access_secret as string) as any;
    } catch {
        return next();
    }

    if (!decoded?._id || !decoded?.tokenId) {
        return next();
    }

    const isActiveSession = await authRedis.isSessionActive(decoded._id.toString(), decoded.tokenId);
    if (!isActiveSession) {
        return next();
    }

    const user = await UserModel.findOne({ _id: decoded._id, isDeleted: false });

    if (user && user.isActive && user.role === decoded.role) {
        req.user = user;
        (req as any).authSession = {
            tokenId: decoded.tokenId,
            deviceId: decoded.deviceId,
            accessToken: token,
        };
    }

    next();
});

export default checkAuth;
