import { z } from "zod";
import {
    HomeSubCategory,
    TargetTenant,
    GasType,
    ElectricityType,
    ParkingType,
    AvailabilityStatus,
} from "./home.interface";

const geoSchema = z.object({
    type: z.literal("Point").default("Point"),
    coordinates: z.tuple([z.number(), z.number()]).default([90.4125, 23.8103]),
});

const locationValidationSchema = z.object({
    address: z.string({ message: "Address is required." }).min(2, "Address must be at least 2 characters."),
    area: z.string({ message: "Area is required." }).min(2, "Area must be at least 2 characters."),
    city: z.string({ message: "City is required." }).min(2, "City must be at least 2 characters."),
    district: z.string().optional(),
    division: z.string().optional(),
    zipCode: z.string().optional(),
    country: z.string().default("Bangladesh"),
    geo: geoSchema.optional(),
});

const homeHighlightValidationSchema = z.object({
    title: z.string().min(1, "Highlight title is required."),
    description: z.string().min(1, "Highlight description is required."),
});

const utilitiesValidationSchema = z.object({
    gasType: z.nativeEnum(GasType).optional(),
    electricityType: z.nativeEnum(ElectricityType).optional(),
    waterBillIncluded: z.boolean().optional(),
    gasBillIncluded: z.boolean().optional(),
    internetIncluded: z.boolean().optional(),
});

const optionalSizeSqFtSchema = z.preprocess((val) => {
    if (val === undefined || val === null) return null;
    if (typeof val === "string") {
        const trimmed = val.trim().toLowerCase();
        if (trimmed === "" || trimmed === "none" || trimmed === "null") return null;
        const parsed = Number(trimmed);
        return isNaN(parsed) ? val : parsed;
    }
    return val;
}, z.number().min(0).nullable().optional());

const availableFromValidationSchema = z.preprocess(
    (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
    z
        .union([z.string(), z.date()])
        .optional()
        .refine(
            (val) => {
                if (val === undefined) return true;
                const parsed = val instanceof Date ? val : new Date(val);
                return !isNaN(parsed.getTime());
            },
            { message: "Invalid availableFrom date format." },
        )
        .refine(
            (val) => {
                if (val === undefined) return true;
                const parsed = val instanceof Date ? val : new Date(val);
                if (isNaN(parsed.getTime())) return true;
                const now = new Date();
                const startOfTodayUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
                return parsed >= startOfTodayUTC;
            },
            { message: "Available from date cannot be in the past. Please choose today or a future date." },
        ),
);

const createHomeZodSchema = z.object({
    owner: z.string().optional(),
    subCategory: z.nativeEnum(HomeSubCategory, { message: "Invalid home subCategory." }),
    targetTenant: z.nativeEnum(TargetTenant).default(TargetTenant.ANY),
    title: z.string({ message: "Title is required." }).min(5).max(200),
    description: z.string({ message: "Description is required." }).min(10),
    highlights: z.array(homeHighlightValidationSchema).optional(),
    images: z.array(z.string()).default([]),
    featuredImage: z.string().optional(),
    videoUrl: z.string().url().optional().or(z.literal("")),

    // Monthly rent & charges
    price: z.number({ message: "Monthly rent price is required." }).min(0),
    originalPrice: z.number().min(0).optional(),
    serviceCharge: z.number().min(0).optional(),
    securityDeposit: z.number().min(0).optional(),
    advanceMonths: z.number().min(0).optional(),
    isNegotiable: z.boolean().optional(),
    utilities: utilitiesValidationSchema.optional(),

    location: locationValidationSchema,
    contactPhone: z.string({ message: "Contact phone is required." }).min(11),
    contactWhatsApp: z.string().optional(),
    contactEmail: z.string().email().optional().or(z.literal("")),

    // Flat / Room specifications
    sizeSqFt: optionalSizeSqFtSchema,
    bedrooms: z.number().min(0).default(1),
    bathrooms: z.number().min(0).default(1),
    balconies: z.number().min(0).optional(),
    hasDrawingRoom: z.boolean().optional(),
    hasDiningRoom: z.boolean().optional(),
    kitchenCount: z.number().min(0).optional(),
    floorLevel: z.number().optional(),
    totalFloors: z.number().min(1).optional(),
    totalSeats: z.number().min(1).optional(),
    availableSeats: z.number().min(0).optional(),

    // Facilities & lifestyle
    isOwner: z.boolean().default(true),
    isFurnished: z.boolean().optional(),
    attachedBath: z.boolean().optional(),
    hasLift: z.boolean().optional(),
    hasGenerator: z.boolean().optional(),
    parkingType: z.nativeEnum(ParkingType).optional(),
    hasCCTV: z.boolean().optional(),
    hasSecurityGuard: z.boolean().optional(),
    mealSystemAvailable: z.boolean().optional(),
    petsAllowed: z.boolean().optional(),
    smokingAllowed: z.boolean().optional(),

    amenities: z.array(z.string()).default([]),
    rules: z.array(z.string()).optional(),
    nearbyPlaces: z.array(z.string()).optional(),

    // Lease & visiting details
    availableFrom: availableFromValidationSchema,
    minimumLeaseMonths: z.number().min(1).optional(),
    noticePeriodMonths: z.number().min(0).optional(),
    preferredViewingTime: z.string().max(120).optional(),
    homeDetails: z.record(z.string(), z.any()).optional(),
});

const updateHomeZodSchema = z.object({
    owner: z.string().optional(),
    subCategory: z.nativeEnum(HomeSubCategory).optional(),
    targetTenant: z.nativeEnum(TargetTenant).optional(),
    title: z.string().min(5).max(200).optional(),
    description: z.string().min(10).optional(),
    highlights: z.array(homeHighlightValidationSchema).optional(),
    images: z.array(z.string()).optional(),
    featuredImage: z.string().optional(),
    videoUrl: z.string().url().optional().or(z.literal("")),

    price: z.number().min(0).optional(),
    originalPrice: z.number().min(0).optional(),
    serviceCharge: z.number().min(0).optional(),
    securityDeposit: z.number().min(0).optional(),
    advanceMonths: z.number().min(0).optional(),
    isNegotiable: z.boolean().optional(),
    utilities: utilitiesValidationSchema.optional(),

    location: locationValidationSchema.partial().optional(),
    contactPhone: z.string().min(11).optional(),
    contactWhatsApp: z.string().optional(),
    contactEmail: z.string().email().optional().or(z.literal("")),

    sizeSqFt: optionalSizeSqFtSchema,
    bedrooms: z.number().min(0).optional(),
    bathrooms: z.number().min(0).optional(),
    balconies: z.number().min(0).optional(),
    hasDrawingRoom: z.boolean().optional(),
    hasDiningRoom: z.boolean().optional(),
    kitchenCount: z.number().min(0).optional(),
    floorLevel: z.number().optional(),
    totalFloors: z.number().min(1).optional(),
    totalSeats: z.number().min(1).optional(),
    availableSeats: z.number().min(0).optional(),

    isOwner: z.boolean().optional(),
    isFurnished: z.boolean().optional(),
    attachedBath: z.boolean().optional(),
    hasLift: z.boolean().optional(),
    hasGenerator: z.boolean().optional(),
    parkingType: z.nativeEnum(ParkingType).optional(),
    hasCCTV: z.boolean().optional(),
    hasSecurityGuard: z.boolean().optional(),
    mealSystemAvailable: z.boolean().optional(),
    petsAllowed: z.boolean().optional(),
    smokingAllowed: z.boolean().optional(),

    amenities: z.array(z.string()).optional(),
    rules: z.array(z.string()).optional(),
    nearbyPlaces: z.array(z.string()).optional(),

    availableFrom: availableFromValidationSchema,
    minimumLeaseMonths: z.number().min(1).optional(),
    noticePeriodMonths: z.number().min(0).optional(),
    preferredViewingTime: z.string().max(120).optional(),
    homeDetails: z.record(z.string(), z.any()).optional(),
});

const updateAvailabilityStatusZodSchema = z.object({
    availabilityStatus: z.nativeEnum(AvailabilityStatus, {
        message: "Invalid availability status. Must be AVAILABLE, BOOKED, RENTED, or EXPIRED.",
    }),
});

const approveOrRejectHomeZodSchema = z.object({
    action: z.enum(["APPROVE", "REJECT"], {
        message: "Action must be either APPROVE or REJECT.",
    }),
    rejectionReason: z.string().min(5).optional(),
});

export const homeValidations = {
    createHomeZodSchema,
    updateHomeZodSchema,
    updateAvailabilityStatusZodSchema,
    approveOrRejectHomeZodSchema,
};
