import mongoose, { Schema } from "mongoose";
import crypto from "crypto";
import { IHome, HomeSubCategory, TargetTenant, GasType, ElectricityType, ParkingType, ListingStatus, AvailabilityStatus, IHomeHighlight, IHomeUtilities } from "./home.interface";

// Sub-schema: Home Highlight
const HomeHighlightSchema = new Schema<IHomeHighlight>(
    {
        title: { type: String, required: true, trim: true },
        description: { type: String, required: true, trim: true },
    },
    { _id: false },
);

// Sub-schema: Utilities & Bills
const HomeUtilitiesSchema = new Schema<IHomeUtilities>(
    {
        gasType: {
            type: String,
            enum: Object.values(GasType),
            default: GasType.LINE_GAS,
        },
        electricityType: {
            type: String,
            enum: Object.values(ElectricityType),
            default: ElectricityType.PREPAID,
        },
        waterBillIncluded: { type: Boolean, default: false },
        gasBillIncluded: { type: Boolean, default: false },
        internetIncluded: { type: Boolean, default: false },
    },
    { _id: false },
);

// Sub-schema: Location with 2dsphere GeoJSON
const LocationSchema = new Schema(
    {
        address: { type: String, required: [true, "Street address is required."], trim: true },
        area: { type: String, required: [true, "Neighborhood or area is required."], trim: true },
        city: { type: String, required: [true, "City is required."], trim: true },
        district: { type: String, trim: true },
        division: { type: String, trim: true },
        zipCode: { type: String, trim: true },
        country: { type: String, default: "Bangladesh", trim: true },
        geo: {
            type: {
                type: String,
                enum: ["Point"],
                default: "Point",
            },
            coordinates: {
                type: [Number], // [longitude, latitude]
                required: [true, "Geographic coordinates [lng, lat] are required."],
                default: [90.4125, 23.8103], // Default: Dhaka center
            },
        },
    },
    { _id: false },
);

// Main Home Schema (Monthly Residential Rentals)
const HomeSchema = new Schema<IHome>(
    {
        createdBy: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: [true, "Created by user ID is required."],
        },
        owner: {
            type: Schema.Types.ObjectId,
            ref: "User",
        },
        subCategory: {
            type: String,
            enum: Object.values(HomeSubCategory),
            required: [true, "Home subCategory is required."],
        },
        targetTenant: {
            type: String,
            enum: Object.values(TargetTenant),
            default: TargetTenant.ANY,
        },
        title: {
            type: String,
            required: [true, "Home title is required."],
            trim: true,
            maxlength: [200, "Title cannot exceed 200 characters."],
        },
        slug: {
            type: String,
            trim: true,
            lowercase: true,
        },
        propertyNumber: {
            type: String,
            trim: true,
        },
        description: {
            type: String,
            required: [true, "Home description is required."],
            trim: true,
        },
        highlights: {
            type: [HomeHighlightSchema],
            default: [],
        },
        images: {
            type: [String],
            default: [],
        },
        featuredImage: {
            type: String,
            trim: true,
        },
        videoUrl: {
            type: String,
            trim: true,
        },

        // Monthly rent & charges
        price: {
            type: Number,
            required: [true, "Monthly rent amount is required."],
            min: [0, "Monthly rent cannot be negative."],
        },
        originalPrice: {
            type: Number,
            min: [0, "Original rent cannot be negative."],
        },
        serviceCharge: {
            type: Number,
            default: 0,
            min: [0, "Service charge cannot be negative."],
        },
        securityDeposit: {
            type: Number,
            default: 0,
            min: [0, "Security deposit cannot be negative."],
        },
        advanceMonths: {
            type: Number,
            default: 1,
            min: [0, "Advance months cannot be negative."],
        },
        isNegotiable: {
            type: Boolean,
            default: false,
        },
        utilities: {
            type: HomeUtilitiesSchema,
            default: () => ({}),
        },

        location: {
            type: LocationSchema,
            required: [true, "Location details are required."],
        },
        contactPhone: {
            type: String,
            required: [true, "Contact phone number is required."],
            trim: true,
        },
        contactWhatsApp: {
            type: String,
            trim: true,
        },
        contactEmail: {
            type: String,
            lowercase: true,
            trim: true,
        },

        // Flat / Room specifications
        sizeSqFt: { type: Number, min: 0, default: null },
        bedrooms: { type: Number, default: 1, min: 0 },
        bathrooms: { type: Number, default: 1, min: 0 },
        balconies: { type: Number, default: 0, min: 0 },
        hasDrawingRoom: { type: Boolean, default: false },
        hasDiningRoom: { type: Boolean, default: false },
        kitchenCount: { type: Number, default: 1, min: 0 },
        floorLevel: { type: Number },
        totalFloors: { type: Number, min: 1 },
        totalSeats: { type: Number, min: 1 },
        availableSeats: { type: Number, min: 0 },

        // Facilities & lifestyle
        isOwner: { type: Boolean, default: true },
        isFurnished: { type: Boolean, default: false },
        attachedBath: { type: Boolean, default: false },
        hasLift: { type: Boolean, default: false },
        hasGenerator: { type: Boolean, default: false },
        parkingType: {
            type: String,
            enum: Object.values(ParkingType),
            default: ParkingType.NONE,
        },
        hasCCTV: { type: Boolean, default: false },
        hasSecurityGuard: { type: Boolean, default: false },
        mealSystemAvailable: { type: Boolean, default: false },
        petsAllowed: { type: Boolean, default: false },
        smokingAllowed: { type: Boolean, default: false },

        amenities: {
            type: [String],
            default: [],
        },
        rules: {
            type: [String],
            default: [],
        },
        nearbyPlaces: {
            type: [String],
            default: [],
        },

        // Lease & visiting details
        availableFrom: { type: Date, default: Date.now },
        minimumLeaseMonths: { type: Number, default: 1, min: 1 },
        noticePeriodMonths: { type: Number, default: 1, min: 0 },
        preferredViewingTime: { type: String, trim: true },

        // Moderation & status
        status: {
            type: String,
            enum: Object.values(ListingStatus),
            default: ListingStatus.PENDING_APPROVAL,
        },
        availabilityStatus: {
            type: String,
            enum: Object.values(AvailabilityStatus),
            default: AvailabilityStatus.AVAILABLE,
        },
        isVerified: {
            type: Boolean,
            default: false,
        },
        isFeatured: {
            type: Boolean,
            default: false,
        },
        viewsCount: {
            type: Number,
            default: 0,
            min: 0,
        },
        favoritesCount: {
            type: Number,
            default: 0,
            min: 0,
        },
        bookmarksCount: {
            type: Number,
            default: 0,
            min: 0,
        },
        ratingAverage: {
            type: Number,
            default: 0,
            min: 0,
            max: 5,
        },
        totalReviews: {
            type: Number,
            default: 0,
            min: 0,
        },
        approvedBy: {
            type: Schema.Types.ObjectId,
            ref: "User",
        },
        approvedAt: {
            type: Date,
        },
        rejectionReason: {
            type: String,
            trim: true,
        },
        publishedAt: {
            type: Date,
        },
        expiresAt: {
            type: Date,
        },
        isDeleted: {
            type: Boolean,
            default: false,
        },
    },
    {
        timestamps: true,
        versionKey: false,
    },
);

// Property number, slug generator & featured image helper
HomeSchema.pre("validate", async function () {
    if (!this.propertyNumber) {
        let isUnique = false;
        let generatedNumber = "";

        while (!isUnique) {
            generatedNumber = crypto.randomInt(1000000, 10000000).toString();
            const existing = await mongoose.models.Home?.findOne({ propertyNumber: generatedNumber });
            if (!existing) {
                isUnique = true;
            }
        }
        this.propertyNumber = generatedNumber;
    }

    if (this.title && (!this.slug || this.isModified("title"))) {
        const baseSlug = this.title
            .toLowerCase()
            .trim()
            .replace(/[^\w\s-]/g, "")
            .replace(/[\s_-]+/g, "-")
            .replace(/^-+|-+$/g, "");

        const randomSuffix = crypto.randomBytes(3).toString("hex");
        this.slug = `${baseSlug || "home"}-${randomSuffix}`;
    }

    if (!this.featuredImage && this.images && this.images.length > 0) {
        this.featuredImage = this.images[0];
    }
});

// Indexes for High Performance Queries
HomeSchema.index({ "location.geo": "2dsphere" });
HomeSchema.index({ slug: 1 }, { unique: true });
HomeSchema.index({ propertyNumber: 1 }, { unique: true, sparse: true });

HomeSchema.index({ status: 1, isDeleted: 1, isFeatured: -1, createdAt: -1 });
HomeSchema.index({ subCategory: 1, targetTenant: 1, status: 1, isDeleted: 1 });
HomeSchema.index({ status: 1, isDeleted: 1, price: 1 });
HomeSchema.index({ "location.city": 1, status: 1, isDeleted: 1 });
HomeSchema.index({ "location.city": 1, "location.area": 1 });
HomeSchema.index({ status: 1, availabilityStatus: 1, isDeleted: 1 });
HomeSchema.index({ availabilityStatus: 1, availableFrom: 1, isDeleted: 1 });
HomeSchema.index({ isVerified: 1, status: 1, isDeleted: 1 });
HomeSchema.index({ status: 1, isDeleted: 1, ratingAverage: -1 });
HomeSchema.index({ createdBy: 1, isDeleted: 1 });
HomeSchema.index({ owner: 1, isDeleted: 1 });

// Full-text search index
HomeSchema.index({
    title: "text",
    description: "text",
    "location.address": "text",
    "location.area": "text",
    "location.city": "text",
});

export const HomeModel = mongoose.model<IHome>("Home", HomeSchema, "homes");
