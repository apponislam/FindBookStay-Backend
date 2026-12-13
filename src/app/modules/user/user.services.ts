import { Response } from "express";
import { Types } from "mongoose";
import httpStatus from "http-status";
import bcrypt from "bcrypt";
import config from "../../config";
import ApiError from "../../../errors/ApiError";
import { UserModel } from "../auth/auth.model";
import { User } from "../auth/auth.interface";
import { HomeModel } from "../home/home.model";
import { homeRedis } from "../home/home.redis";
import { StayModel } from "../stay/stay.model";
import { stayRedis } from "../stay/stay.redis";
import { TurfModel } from "../turf/turf.model";
import { turfRedis } from "../turf/turf.redis";
import { PropertyModel } from "../property/property.model";
import { propertyRedis } from "../property/property.redis";
import { activityLogServices } from "../activityLog/activityLog.services";
import { IUserStats } from "./user.interface";
import { userRedis } from "./user.redis";
import { authRedis } from "../auth/auth.redis";
import { emitToUser } from "../../../utils/socket";

const toBoolean = (val: any): boolean | undefined => {
    if (val === undefined || val === null || val === "") return undefined;
    if (typeof val === "boolean") return val;
    const str = String(val).toLowerCase().trim();
    if (str === "true" || str === "1") return true;
    if (str === "false" || str === "0") return false;
    return undefined;
};

/**
 * Get all users with searching, filtering, and pagination (Admin only)
 */
const getAllUsers = async (filters: Record<string, any>) => {
    const query: any = {};

    // 1. Deletion status: default is false unless explicitly requested
    if (filters.isDeleted === "true" || filters.isDeleted === true) {
        query.isDeleted = true;
    } else if (filters.isDeleted === "all") {
        // No isDeleted filter
    } else {
        query.isDeleted = false;
    }

    // 2. Active status
    const isActive = toBoolean(filters.isActive);
    if (isActive !== undefined) {
        query.isActive = isActive;
    }

    // 3. Role filter
    if (filters.role) {
        query.role = String(filters.role).toUpperCase();
    }

    // 4. Verification filter
    const isEmailVerified = toBoolean(filters.isEmailVerified);
    if (isEmailVerified !== undefined) {
        query.isEmailVerified = isEmailVerified;
    }

    // 5. Publisher flags
    const hasHome = toBoolean(filters.hasHome);
    if (hasHome !== undefined) query.hasHome = hasHome;

    const hasStay = toBoolean(filters.hasStay);
    if (hasStay !== undefined) query.hasStay = hasStay;

    const hasTurf = toBoolean(filters.hasTurf);
    if (hasTurf !== undefined) query.hasTurf = hasTurf;

    const hasProperty = toBoolean(filters.hasProperty);
    if (hasProperty !== undefined) query.hasProperty = hasProperty;

    // 6. Search across name, email, phone, referralCode
    const rawSearch = filters.searchTerm || filters.search || filters.q;
    if (rawSearch && typeof rawSearch === "string" && rawSearch.trim().length > 0) {
        const term = rawSearch.trim();
        query.$or = [
            { name: { $regex: term, $options: "i" } },
            { email: { $regex: term, $options: "i" } },
            { phone: { $regex: term, $options: "i" } },
            { referralCode: { $regex: term, $options: "i" } },
        ];
    }

    // 7. Pagination & Sorting
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 10));
    const skip = (page - 1) * limit;

    let sort: any = { createdAt: -1 };
    if (filters.sortBy) {
        const order = String(filters.sortOrder || "desc").toLowerCase() === "asc" ? 1 : -1;
        if (filters.sortBy === "name") sort = { name: order };
        else if (filters.sortBy === "email") sort = { email: order };
        else if (filters.sortBy === "lastLogin") sort = { lastLogin: order };
        else if (filters.sortBy === "createdAt") sort = { createdAt: order };
    }

    const [users, total] = await Promise.all([
        UserModel.find(query)
            .select("-password")
            .populate("disabledBy", "name email")
            .populate("referredBy", "name email referralCode")
            .sort(sort)
            .skip(skip)
            .limit(limit)
            .lean(),
        UserModel.countDocuments(query),
    ]);

    const totalPages = Math.ceil(total / limit) || 1;

    return {
        meta: {
            page,
            limit,
            total,
            totalPages,
            hasNext: page < totalPages,
            hasPrev: page > 1,
        },
        data: users,
    };
};

/**
 * Get single user by ID with populated details and total listings count (Redis Cached)
 */
const getUserById = async (userId: string) => {
    if (!Types.ObjectId.isValid(userId)) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Invalid user ID format.");
    }

    // 1. Check Redis cache first
    const cachedProfile = await userRedis.getCachedUserProfile(userId);
    if (cachedProfile) {
        return cachedProfile;
    }

    const user = await UserModel.findById(userId)
        .select("-password")
        .populate("disabledBy", "name email role")
        .populate("referredBy", "name email referralCode")
        .lean();

    if (!user) {
        throw new ApiError(httpStatus.NOT_FOUND, "User account not found.");
    }

    // Aggregate user's active listings count across all verticals
    const [homesCount, staysCount, turfsCount, propertiesCount] = await Promise.all([
        HomeModel.countDocuments({ createdBy: new Types.ObjectId(userId), isDeleted: false }),
        StayModel.countDocuments({ createdBy: new Types.ObjectId(userId), isDeleted: false }),
        TurfModel.countDocuments({ createdBy: new Types.ObjectId(userId), isDeleted: false }),
        PropertyModel.countDocuments({ createdBy: new Types.ObjectId(userId), isDeleted: false }),
    ]);
    const listingsCount = homesCount + staysCount + turfsCount + propertiesCount;

    const result = {
        ...user,
        listingsCount,
    };

    // 2. Set cache in Redis
    await userRedis.setCachedUserProfile(userId, result);

    return result;
};

/**
 * Disable or Enable user account with reason note (Admin only)
 * Engineered with instant token revocation, listing cascade deactivation, and cache invalidation
 */
const updateUserStatus = async (
    userId: string,
    adminId: string,
    payload: { isActive: boolean; reason?: string },
    meta?: { ip?: string; userAgent?: string }
) => {
    if (!Types.ObjectId.isValid(userId)) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Invalid user ID format.");
    }

    if (userId === adminId && payload.isActive === false) {
        throw new ApiError(httpStatus.FORBIDDEN, "Administrators cannot disable their own account.");
    }

    const user = await UserModel.findById(userId);
    if (!user) {
        throw new ApiError(httpStatus.NOT_FOUND, "User account not found.");
    }

    const prevStatus = user.isActive;
    user.isActive = payload.isActive;

    if (payload.isActive === false) {
        user.disabledReason = payload.reason?.trim() || "Disabled by administrator.";
        user.disabledAt = new Date();
        user.disabledBy = new Types.ObjectId(adminId);
    } else {
        user.disabledReason = null;
        user.disabledAt = null;
        user.disabledBy = null;
    }

    await user.save();

    // Invalidate user cache and global stats
    await userRedis.invalidateUser(userId);

    // If disabled: instantly revoke all active sessions & refresh tokens and cascade deactivation + cache purge to listings
    if (payload.isActive === false) {
        await authRedis.revokeAllUserRefreshTokens(userId);
        emitToUser(userId, "session_revoked", {
            userId,
            allDevices: true,
            reason: "ACCOUNT_DISABLED",
            message: "Your account has been disabled.",
        });

        const [homes, stays, turfs, properties] = await Promise.all([
            HomeModel.find({ createdBy: user._id, isDeleted: false }).select("_id slug propertyNumber").lean(),
            StayModel.find({ createdBy: user._id, isDeleted: false }).select("_id slug propertyNumber").lean(),
            TurfModel.find({ createdBy: user._id, isDeleted: false }).select("_id slug propertyNumber").lean(),
            PropertyModel.find({ createdBy: user._id, isDeleted: false }).select("_id slug propertyNumber").lean(),
        ]);

        await Promise.all([
            HomeModel.updateMany({ createdBy: user._id, isDeleted: false }, { $set: { status: "INACTIVE" } }),
            StayModel.updateMany({ createdBy: user._id, isDeleted: false }, { $set: { status: "INACTIVE" } }),
            TurfModel.updateMany({ createdBy: user._id, isDeleted: false }, { $set: { status: "INACTIVE" } }),
            PropertyModel.updateMany({ createdBy: user._id, isDeleted: false }, { $set: { status: "INACTIVE" } }),
        ]);

        for (const h of homes) await homeRedis.invalidateHome(h._id.toString(), h.slug, h.propertyNumber);
        for (const s of stays) await stayRedis.invalidateStay(s._id.toString(), s.slug, s.propertyNumber);
        for (const t of turfs) await turfRedis.invalidateTurf(t._id.toString(), t.slug, t.propertyNumber);
        for (const p of properties) await propertyRedis.invalidateProperty(p._id.toString(), p.slug, p.propertyNumber);
    }

    // Audit log
    activityLogServices.createActivityLog({
        user: new Types.ObjectId(adminId),
        role: "ADMIN",
        action: payload.isActive ? "ENABLE_USER" : "DISABLE_USER",
        module: "USER" as any,
        description: `Admin ${payload.isActive ? "enabled" : "disabled"} account for user: ${user.email}. Status note: "${user.disabledReason || "N/A"}"`,
        status: "SUCCESS",
        ipAddress: meta?.ip,
        userAgent: meta?.userAgent,
        metadata: {
            targetUserId: user._id,
            previousStatus: prevStatus,
            newStatus: user.isActive,
            reason: user.disabledReason,
        },
    });

    return {
        _id: user._id,
        name: user.name,
        email: user.email,
        isActive: user.isActive,
        disabledReason: user.disabledReason,
        disabledAt: user.disabledAt,
        disabledBy: user.disabledBy,
    };
};

/**
 * Force password change for a user by Administrator
 * Engineered with instant active token revocation and cache eviction
 */
const changeUserPasswordByAdmin = async (
    userId: string,
    adminId: string,
    newPassword: string,
    meta?: { ip?: string; userAgent?: string }
) => {
    if (!Types.ObjectId.isValid(userId)) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Invalid user ID format.");
    }

    if (!newPassword || newPassword.length < 6) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Password must be at least 6 characters long.");
    }

    const user = await UserModel.findById(userId);
    if (!user) {
        throw new ApiError(httpStatus.NOT_FOUND, "User account not found.");
    }

    const hashedPassword = await bcrypt.hash(newPassword, Number(config.bcrypt_salt_rounds));
    user.password = hashedPassword;
    await user.save();

    // Revoke all existing sessions and refresh tokens across all devices
    await authRedis.revokeAllUserRefreshTokens(userId);
    await userRedis.invalidateUser(userId);
    emitToUser(userId, "session_revoked", {
        userId,
        allDevices: true,
        reason: "PASSWORD_CHANGED_BY_ADMIN",
        message: "Your password was updated by an administrator. Please sign in again.",
    });

    // Audit log
    activityLogServices.createActivityLog({
        user: new Types.ObjectId(adminId),
        role: "ADMIN",
        action: "UPDATE_PASSWORD",
        module: "USER" as any,
        description: `Admin forced password update for user account: ${user.email}`,
        status: "SUCCESS",
        ipAddress: meta?.ip,
        userAgent: meta?.userAgent,
        metadata: {
            targetUserId: user._id,
            targetEmail: user.email,
        },
    });

    return {
        message: "User password updated successfully by administrator. All existing sessions were revoked.",
        userId: user._id,
    };
};

/**
 * Update user details by Administrator (role, name, phone, email verification, etc.)
 */
const updateUserByAdmin = async (
    userId: string,
    adminId: string,
    payload: Partial<User>,
    meta?: { ip?: string; userAgent?: string }
) => {
    if (!Types.ObjectId.isValid(userId)) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Invalid user ID format.");
    }

    const user = await UserModel.findById(userId);
    if (!user) {
        throw new ApiError(httpStatus.NOT_FOUND, "User account not found.");
    }

    // Disallow password update via this endpoint
    const cleanPayload = { ...payload };
    delete cleanPayload.password;
    delete (cleanPayload as any)._id;

    // Check phone duplicate if updated
    if (cleanPayload.phone && cleanPayload.phone !== user.phone) {
        const existingPhone = await UserModel.findOne({
            phone: cleanPayload.phone.trim(),
            _id: { $ne: user._id },
            isDeleted: false,
        });
        if (existingPhone) {
            throw new ApiError(httpStatus.BAD_REQUEST, "Another account is already using this phone number.");
        }
    }

    const updatedUser = await UserModel.findByIdAndUpdate(
        userId,
        { $set: cleanPayload },
        { new: true, runValidators: true }
    ).select("-password");

    // Invalidate user cache
    await userRedis.invalidateUser(userId);

    // Audit log
    activityLogServices.createActivityLog({
        user: new Types.ObjectId(adminId),
        role: "ADMIN",
        action: "UPDATE_PROFILE",
        module: "USER" as any,
        description: `Admin updated profile for user: ${user.email}`,
        status: "SUCCESS",
        ipAddress: meta?.ip,
        userAgent: meta?.userAgent,
        metadata: {
            targetUserId: user._id,
            updatedFields: Object.keys(cleanPayload),
        },
    });

    return updatedUser;
};

/**
 * Delete or Soft-delete user account by Administrator
 * Engineered with cascade token revocation and listing cache purges
 */
const deleteUserByAdmin = async (
    userId: string,
    adminId: string,
    hardDelete: boolean = false,
    meta?: { ip?: string; userAgent?: string }
) => {
    if (!Types.ObjectId.isValid(userId)) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Invalid user ID format.");
    }

    if (userId === adminId) {
        throw new ApiError(httpStatus.FORBIDDEN, "Administrators cannot delete their own account.");
    }

    const user = await UserModel.findById(userId);
    if (!user) {
        throw new ApiError(httpStatus.NOT_FOUND, "User account not found.");
    }

    // Revoke all refresh tokens & active sessions
    await authRedis.revokeAllUserRefreshTokens(userId);
    emitToUser(userId, "session_revoked", {
        userId,
        allDevices: true,
        reason: "ACCOUNT_DELETED",
        message: "Your account has been removed.",
    });

    // Invalidate user cache
    await userRedis.invalidateUser(userId);

    // Find and invalidate user's listings across all verticals
    const [homes, stays, turfs, properties] = await Promise.all([
        HomeModel.find({ createdBy: user._id }).select("_id slug propertyNumber").lean(),
        StayModel.find({ createdBy: user._id }).select("_id slug propertyNumber").lean(),
        TurfModel.find({ createdBy: user._id }).select("_id slug propertyNumber").lean(),
        PropertyModel.find({ createdBy: user._id }).select("_id slug propertyNumber").lean(),
    ]);

    if (hardDelete) {
        await UserModel.findByIdAndDelete(userId);
        await Promise.all([
            HomeModel.deleteMany({ createdBy: user._id }),
            StayModel.deleteMany({ createdBy: user._id }),
            TurfModel.deleteMany({ createdBy: user._id }),
            PropertyModel.deleteMany({ createdBy: user._id }),
        ]);
    } else {
        user.isDeleted = true;
        user.isActive = false;
        user.disabledReason = "Account deleted by administrator.";
        user.disabledAt = new Date();
        user.disabledBy = new Types.ObjectId(adminId);
        await user.save();

        await Promise.all([
            HomeModel.updateMany({ createdBy: user._id, isDeleted: false }, { $set: { isDeleted: true, status: "INACTIVE" } }),
            StayModel.updateMany({ createdBy: user._id, isDeleted: false }, { $set: { isDeleted: true, status: "INACTIVE" } }),
            TurfModel.updateMany({ createdBy: user._id, isDeleted: false }, { $set: { isDeleted: true, status: "INACTIVE" } }),
            PropertyModel.updateMany({ createdBy: user._id, isDeleted: false }, { $set: { isDeleted: true, status: "INACTIVE" } }),
        ]);
    }

    // Purge cached listing documents from Redis
    for (const h of homes) await homeRedis.invalidateHome(h._id.toString(), h.slug, h.propertyNumber);
    for (const s of stays) await stayRedis.invalidateStay(s._id.toString(), s.slug, s.propertyNumber);
    for (const t of turfs) await turfRedis.invalidateTurf(t._id.toString(), t.slug, t.propertyNumber);
    for (const p of properties) await propertyRedis.invalidateProperty(p._id.toString(), p.slug, p.propertyNumber);

    // Audit log
    activityLogServices.createActivityLog({
        user: new Types.ObjectId(adminId),
        role: "ADMIN",
        action: hardDelete ? "HARD_DELETE_USER" : "DELETE_ACCOUNT",
        module: "USER" as any,
        description: `Admin ${hardDelete ? "permanently deleted" : "soft deleted"} user: ${user.email}`,
        status: "SUCCESS",
        ipAddress: meta?.ip,
        userAgent: meta?.userAgent,
        metadata: {
            targetUserId: user._id,
            targetEmail: user.email,
            hardDelete,
        },
    });

    return {
        message: `User account ${hardDelete ? "permanently deleted" : "deactivated and deleted"} successfully.`,
    };
};

/**
 * Get comprehensive User Analytics & Statistics for Admin Dashboard
 * Engineered with Redis Cache-Aside layer (10-minute TTL)
 */
const getUserStats = async (): Promise<IUserStats> => {
    // 1. Try Redis cache
    const cachedStats = await userRedis.getCachedUserStats();
    if (cachedStats) {
        return cachedStats;
    }

    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
        totalUsers,
        activeUsers,
        disabledUsers,
        deletedUsers,
        verifiedUsers,
        adminCount,
        homeOwners,
        stayHosts,
        turfManagers,
        propertyDealers,
        newUsersLast7Days,
        newUsersLast30Days,
    ] = await Promise.all([
        UserModel.countDocuments({ isDeleted: false }),
        UserModel.countDocuments({ isDeleted: false, isActive: true }),
        UserModel.countDocuments({ isDeleted: false, isActive: false }),
        UserModel.countDocuments({ isDeleted: true }),
        UserModel.countDocuments({ isDeleted: false, isEmailVerified: true }),
        UserModel.countDocuments({ isDeleted: false, role: "ADMIN" }),
        UserModel.countDocuments({ isDeleted: false, hasHome: true }),
        UserModel.countDocuments({ isDeleted: false, hasStay: true }),
        UserModel.countDocuments({ isDeleted: false, hasTurf: true }),
        UserModel.countDocuments({ isDeleted: false, hasProperty: true }),
        UserModel.countDocuments({ isDeleted: false, createdAt: { $gte: sevenDaysAgo } }),
        UserModel.countDocuments({ isDeleted: false, createdAt: { $gte: thirtyDaysAgo } }),
    ]);

    const stats: IUserStats = {
        totalUsers,
        activeUsers,
        disabledUsers,
        deletedUsers,
        verifiedUsers,
        adminCount,
        publishers: {
            home: homeOwners,
            stay: stayHosts,
            turf: turfManagers,
            property: propertyDealers,
        },
        newUsersLast7Days,
        newUsersLast30Days,
    };

    // 2. Set cache in Redis
    await userRedis.setCachedUserStats(stats);

    return stats;
};

/**
 * Active Device Session Management: List active sessions
 */
const getUserSessions = async (userId: string) => {
    if (!Types.ObjectId.isValid(userId)) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Invalid user ID format.");
    }

    const user = await UserModel.findById(userId).select("knownDevices name email").lean();
    if (!user) {
        throw new ApiError(httpStatus.NOT_FOUND, "User account not found.");
    }

    return user.knownDevices || [];
};

/**
 * Active Device Session Management: Terminate a specific device session and revoke its tokens
 */
const terminateUserSession = async (
    userId: string,
    targetDeviceId: string,
    actorId?: string,
    meta?: { ip?: string; userAgent?: string },
    actorRole: string = "ADMIN"
) => {
    if (!Types.ObjectId.isValid(userId)) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Invalid user ID format.");
    }

    const user = await UserModel.findById(userId);
    if (!user) {
        throw new ApiError(httpStatus.NOT_FOUND, "User account not found.");
    }

    const initialCount = user.knownDevices?.length || 0;
    user.knownDevices = (user.knownDevices || []).filter(
        (device) => device.deviceId !== targetDeviceId
    );

    if (user.knownDevices.length === initialCount) {
        throw new ApiError(httpStatus.NOT_FOUND, "Device session not found or already terminated.");
    }

    await user.save();

    // Immediately revoke all active access & refresh tokens bound to this device in Redis
    await authRedis.revokeDeviceSessions(userId, targetDeviceId);
    await userRedis.invalidateUser(userId);

    // Notify connected sockets for real-time forced sign-out on that device
    emitToUser(userId, "session_revoked", {
        userId,
        deviceId: targetDeviceId,
        allDevices: false,
        reason: "SESSION_TERMINATED",
        message: "This device session has been terminated. Please sign in again.",
    });

    // Audit log
    if (actorId) {
        activityLogServices.createActivityLog({
            user: new Types.ObjectId(actorId),
            role: actorRole,
            action: "TERMINATE_SESSION" as any,
            module: "USER" as any,
            description: `Terminated device session "${targetDeviceId}" for user: ${user.email}`,
            status: "SUCCESS",
            ipAddress: meta?.ip,
            userAgent: meta?.userAgent,
            metadata: { targetUserId: user._id, deviceId: targetDeviceId },
        });
    }

    return {
        message: "Device session terminated successfully.",
        deviceId: targetDeviceId,
        remainingSessions: user.knownDevices.length,
    };
};

/**
 * Active Device Session Management: Terminate all sessions and revoke tokens
 */
const terminateAllUserSessions = async (
    userId: string,
    actorId?: string,
    meta?: { ip?: string; userAgent?: string },
    actorRole: string = "ADMIN"
) => {
    if (!Types.ObjectId.isValid(userId)) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Invalid user ID format.");
    }

    const user = await UserModel.findById(userId);
    if (!user) {
        throw new ApiError(httpStatus.NOT_FOUND, "User account not found.");
    }

    user.knownDevices = [];
    await user.save();

    // Revoke all active access & refresh tokens across all devices in Redis
    await authRedis.revokeAllUserRefreshTokens(userId);
    await userRedis.invalidateUser(userId);

    // Notify all connected sockets for real-time forced sign-out
    emitToUser(userId, "session_revoked", {
        userId,
        allDevices: true,
        reason: "ALL_SESSIONS_TERMINATED",
        message: "All active sessions have been terminated. Please sign in again.",
    });

    // Audit log
    if (actorId) {
        activityLogServices.createActivityLog({
            user: new Types.ObjectId(actorId),
            role: actorRole,
            action: "TERMINATE_ALL_SESSIONS" as any,
            module: "USER" as any,
            description: `Terminated all active device sessions for user: ${user.email}`,
            status: "SUCCESS",
            ipAddress: meta?.ip,
            userAgent: meta?.userAgent,
            metadata: { targetUserId: user._id },
        });
    }

    return {
        message: "All active device sessions and tokens have been revoked successfully.",
    };
};

const writeChunkWithBackpressure = (res: Response, chunk: string): Promise<void> => {
    if (!chunk || res.writableEnded || res.destroyed) {
        return Promise.resolve();
    }

    const canContinue = res.write(chunk);
    if (canContinue) {
        return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
        const cleanup = () => {
            res.off("drain", onDrain);
            res.off("close", onClose);
            res.off("error", onError);
        };
        const onDrain = () => {
            cleanup();
            resolve();
        };
        const onClose = () => {
            cleanup();
            resolve();
        };
        const onError = (err: Error) => {
            cleanup();
            reject(err);
        };

        res.once("drain", onDrain);
        res.once("close", onClose);
        res.once("error", onError);
    });
};

const escapeCsvField = (value: unknown): string => {
    if (value === null || value === undefined) return "";
    const str = value instanceof Date ? value.toISOString() : String(value);
    if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
};

const toCsvRow = (doc: Record<string, any>): string => {
    return [
        escapeCsvField(doc._id?.toString()),
        escapeCsvField(doc.name),
        escapeCsvField(doc.email),
        escapeCsvField(doc.phone || ""),
        escapeCsvField(doc.role),
        escapeCsvField(Boolean(doc.isActive)),
        escapeCsvField(Boolean(doc.isEmailVerified)),
        escapeCsvField(Boolean(doc.isDeleted)),
        escapeCsvField(doc.referralCode || ""),
        escapeCsvField(doc.lastLogin ? new Date(doc.lastLogin).toISOString() : ""),
        escapeCsvField(doc.createdAt ? new Date(doc.createdAt).toISOString() : ""),
    ].join(",");
};

/**
 * High-performance, Backpressure-Safe Streaming Export for 1M+ Users
 * Uses lean MongoDB cursors (batchSize: 1000), buffered writes with drain handling,
 * disk-spill sorting, and automatic cursor cleanup on client disconnect.
 */
const exportUsersStream = async (
    res: Response,
    filters: Record<string, any>,
    adminId?: string,
    meta?: { ip?: string; userAgent?: string }
) => {
    const query: any = {};

    if (filters.isDeleted === "true" || filters.isDeleted === true) {
        query.isDeleted = true;
    } else if (filters.isDeleted === "all") {
        // No isDeleted filter
    } else {
        query.isDeleted = false;
    }

    const isActive = toBoolean(filters.isActive);
    if (isActive !== undefined) query.isActive = isActive;

    if (filters.role) query.role = String(filters.role).toUpperCase();

    const isEmailVerified = toBoolean(filters.isEmailVerified);
    if (isEmailVerified !== undefined) query.isEmailVerified = isEmailVerified;

    if (filters.startDate || filters.endDate) {
        query.createdAt = {};
        if (filters.startDate) query.createdAt.$gte = new Date(String(filters.startDate));
        if (filters.endDate) query.createdAt.$lte = new Date(String(filters.endDate));
    }

    const rawSearch = filters.searchTerm || filters.search || filters.q;
    if (rawSearch && typeof rawSearch === "string" && rawSearch.trim().length > 0) {
        const term = rawSearch.trim();
        query.$or = [
            { name: { $regex: term, $options: "i" } },
            { email: { $regex: term, $options: "i" } },
            { phone: { $regex: term, $options: "i" } },
            { referralCode: { $regex: term, $options: "i" } },
        ];
    }

    const rawFormat = String(filters.format || "json").toLowerCase().trim();
    const format: "json" | "ndjson" | "csv" =
        rawFormat === "csv" ? "csv" : rawFormat === "ndjson" ? "ndjson" : "json";

    const maxRows = filters.limit ? Math.max(1, Number(filters.limit)) : 0;
    const timestamp = Date.now();

    // Prevent Node HTTP socket timeout on multi-minute 1M-row streams
    res.req?.setTimeout?.(0);
    res.setTimeout?.(0);

    const contentType =
        format === "csv"
            ? "text/csv; charset=utf-8"
            : format === "ndjson"
            ? "application/x-ndjson; charset=utf-8"
            : "application/json; charset=utf-8";

    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="users_export_${timestamp}.${format}"`);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.flushHeaders();

    let cursorQuery = UserModel.find(query)
        .select("-password -fcmTokens -knownDevices -wrongReferralCode")
        .sort({ createdAt: -1 })
        .allowDiskUse(true)
        .lean();

    if (maxRows > 0 && !isNaN(maxRows)) {
        cursorQuery = cursorQuery.limit(maxRows);
    }

    const cursor = cursorQuery.cursor({ batchSize: 1000 });

    let isAborted = false;
    const onClientClose = () => {
        if (!res.writableFinished) {
            isAborted = true;
            cursor.close().catch(() => {});
        }
    };
    res.on("close", onClientClose);

    const FLUSH_BATCH_SIZE = 200;
    let exportedCount = 0;
    let buffer: string[] = [];

    try {
        if (format === "json") {
            await writeChunkWithBackpressure(res, "[\n");
        } else if (format === "csv") {
            await writeChunkWithBackpressure(
                res,
                "id,name,email,phone,role,isActive,isEmailVerified,isDeleted,referralCode,lastLogin,createdAt\n"
            );
        }

        for await (const doc of cursor) {
            if (isAborted || res.destroyed) break;

            if (format === "csv") {
                buffer.push(toCsvRow(doc as Record<string, any>) + "\n");
            } else if (format === "ndjson") {
                buffer.push(JSON.stringify(doc) + "\n");
            } else {
                buffer.push((exportedCount === 0 ? "" : ",\n") + JSON.stringify(doc));
            }

            exportedCount++;

            if (buffer.length >= FLUSH_BATCH_SIZE) {
                await writeChunkWithBackpressure(res, buffer.join(""));
                buffer = [];
            }
        }

        if (!isAborted && !res.destroyed) {
            if (buffer.length > 0) {
                await writeChunkWithBackpressure(res, buffer.join(""));
                buffer = [];
            }
            if (format === "json") {
                await writeChunkWithBackpressure(res, "\n]");
            }
            res.end();
        }
    } catch (error) {
        console.error("❌ [Export Users Stream Error]:", error);
        if (!res.writableEnded && !res.destroyed) {
            res.destroy(error instanceof Error ? error : undefined);
        }
    } finally {
        res.off("close", onClientClose);
        await cursor.close().catch(() => {});

        if (adminId) {
            activityLogServices.createActivityLog({
                user: new Types.ObjectId(adminId),
                role: "ADMIN",
                action: "EXPORT_USERS" as any,
                module: "USER" as any,
                description: `${isAborted ? "Aborted" : "Completed"} streaming ${format.toUpperCase()} export of ${exportedCount} user(s)`,
                status: isAborted ? "WARNING" : "SUCCESS",
                ipAddress: meta?.ip,
                userAgent: meta?.userAgent,
                metadata: {
                    format,
                    exportedCount,
                    aborted: isAborted,
                },
            });
        }
    }
};

export const userServices = {
    getAllUsers,
    getUserById,
    updateUserStatus,
    changeUserPasswordByAdmin,
    updateUserByAdmin,
    deleteUserByAdmin,
    getUserStats,
    getUserSessions,
    terminateUserSession,
    terminateAllUserSessions,
    exportUsersStream,
};
