import { HomeModel } from "../modules/home/home.model";
import { AvailabilityStatus } from "../modules/home/home.interface";
import { homeRedis } from "../modules/home/home.redis";

const ONE_HOUR_MS = 60 * 60 * 1000;

let periodicTimer: NodeJS.Timeout | null = null;
let midnightTimer: NodeJS.Timeout | null = null;
let isRunning = false;

export const getStartOfTodayUTC = (): Date => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
};

/**
 * Mark all AVAILABLE home listings whose availableFrom date has passed as EXPIRED.
 */
export const expirePastDueHomes = async (): Promise<number> => {
    if (isRunning) return 0;
    isRunning = true;

    try {
        const startOfToday = getStartOfTodayUTC();
        const result = await HomeModel.updateMany(
            {
                isDeleted: false,
                availabilityStatus: AvailabilityStatus.AVAILABLE,
                availableFrom: { $lt: startOfToday },
            },
            {
                $set: { availabilityStatus: AvailabilityStatus.EXPIRED },
            }
        );

        if (result.modifiedCount > 0) {
            await homeRedis.invalidateAllHomeLists();
            console.log(`⏰ [Job:HomeExpiration] Marked ${result.modifiedCount} expired home listing(s) as EXPIRED.`);
        }

        return result.modifiedCount;
    } catch (error) {
        console.error("❌ [Job:HomeExpiration] Failed to expire past-due homes:", error);
        return 0;
    } finally {
        isRunning = false;
    }
};

/**
 * Schedule an exact run shortly after midnight UTC each day.
 */
const scheduleNextMidnightRun = (): void => {
    const now = new Date();
    const nextMidnightUTC = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 5)
    );
    const delayMs = Math.max(1000, nextMidnightUTC.getTime() - now.getTime());

    midnightTimer = setTimeout(async () => {
        await expirePastDueHomes();
        scheduleNextMidnightRun();
    }, delayMs);

    midnightTimer.unref();
};

export const startHomeExpirationJob = (): void => {
    // Run once immediately on server startup
    void expirePastDueHomes();

    // Schedule daily midnight UTC sweep + hourly safety interval
    scheduleNextMidnightRun();
    periodicTimer = setInterval(() => {
        void expirePastDueHomes();
    }, ONE_HOUR_MS);
    periodicTimer.unref();

    console.log("🕒 [Job:HomeExpiration] Scheduled daily midnight & hourly home expiration checks.");
};

export const stopHomeExpirationJob = (): void => {
    if (midnightTimer) {
        clearTimeout(midnightTimer);
        midnightTimer = null;
    }
    if (periodicTimer) {
        clearInterval(periodicTimer);
        periodicTimer = null;
    }
};

