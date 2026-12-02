import { SiteSettingsModel } from "./siteSettings.model";
import { ISiteSettings } from "./siteSettings.interface";
import { siteSettingsRedis } from "./siteSettings.redis";

export const DEFAULT_SITE_SETTINGS: Omit<ISiteSettings, "_id" | "createdAt" | "updatedAt"> = {
    siteName: "FindBookStay",
    siteTagline: "Find, Book & Stay with Ease",
    siteLogo: "/public/logo.png",
    siteFavicon: "/public/favicon.ico",
    supportEmail: "support@findbookstay.com",
    supportPhone: "+8801700000000",
    emergencyContact: "",
    officeAddress: "Banani, Dhaka, Bangladesh",
    socialLinks: {
        facebook: "",
        instagram: "",
        twitter: "",
        youtube: "",
        linkedin: "",
        whatsapp: "",
        tiktok: "",
        telegram: "",
    },
    businessRules: {
        platformCommissionRate: 5,
        minimumBookingAdvanceHours: 2,
        cancellationWindowHours: 24,
        taxPercentage: 0,
        defaultCurrency: "BDT",
        currencySymbol: "৳",
        enableInstantBooking: true,
        securityDepositRequired: false,
    },
    features: {
        enableHomes: true,
        enableStays: true,
        enableTurfs: true,
        enableProperties: true,
        enableTolets: true,
        enableReviews: true,
        enableDirectMessaging: true,
    },
    appSettings: {
        minSupportedAppVersion: "1.0.0",
        latestAppVersion: "1.0.0",
        forceAppUpdate: false,
        appStoreUrl: "",
        playStoreUrl: "",
    },
    maintenance: {
        isMaintenanceMode: false,
        maintenanceMessage: "We are currently undergoing scheduled maintenance. Please check back shortly.",
        expectedDowntimeEnd: null,
    },
    seo: {
        metaTitle: "FindBookStay - Find, Book & Rent Homes, Stays, Turfs & Properties",
        metaDescription:
            "FindBookStay is your premier platform to find, book, and enjoy residential homes, temporary stays, vacation rentals, sports turfs, and commercial & residential properties.",
        metaKeywords: ["homes", "stays", "turfs", "properties", "rent", "tolet", "booking", "apartment", "hotel", "bangladesh"],
        ogImage: "/public/og-image.png",
    },
    updatedBy: null,
};

export const seedSiteSettings = async (): Promise<void> => {
    try {
        const existing = await SiteSettingsModel.findOne();

        if (!existing) {
            const created = await SiteSettingsModel.create(DEFAULT_SITE_SETTINGS);
            await siteSettingsRedis.setCachedSiteSettings(created.toObject ? created.toObject() : created);
            console.log("✅ Default site settings seeded successfully.");
            return;
        }

        // Backfill any missing nested sections on existing documents without overwriting configured values
        const backfillSet: Record<string, any> = {};

        if (!existing.features) {
            backfillSet.features = DEFAULT_SITE_SETTINGS.features;
        }

        if (Object.keys(backfillSet).length > 0) {
            const updated = await SiteSettingsModel.findByIdAndUpdate(
                existing._id,
                { $set: backfillSet },
                { new: true }
            );
            if (updated) {
                await siteSettingsRedis.setCachedSiteSettings(updated.toObject ? updated.toObject() : updated);
            }
            console.log("✅ Site settings backfilled with missing default sections.");
        } else {
            console.log("✅ Site settings already exist, skipping seeding.");
        }
    } catch (error) {
        console.error("❌ [Seed SiteSettings] Error seeding site settings:", error);
    }
};

