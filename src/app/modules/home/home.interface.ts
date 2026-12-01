import { Types } from "mongoose";

export enum HomeSubCategory {
    FAMILY_FLAT = "FAMILY_FLAT",
    BACHELOR_SEAT = "BACHELOR_SEAT",
    SINGLE_ROOM = "SINGLE_ROOM",
    SUBLET = "SUBLET",
    STUDIO_APARTMENT = "STUDIO_APARTMENT",
    HOSTEL = "HOSTEL",
}

export enum TargetTenant {
    FAMILY = "FAMILY",
    BACHELOR_MALE = "BACHELOR_MALE",
    BACHELOR_FEMALE = "BACHELOR_FEMALE",
    STUDENT = "STUDENT",
    JOB_HOLDER = "JOB_HOLDER",
    ANY = "ANY",
}

export enum GasType {
    LINE_GAS = "LINE_GAS",
    CYLINDER = "CYLINDER",
    NONE = "NONE",
}

export enum ElectricityType {
    PREPAID = "PREPAID",
    POSTPAID = "POSTPAID",
    INCLUDED = "INCLUDED",
}

export enum ParkingType {
    NONE = "NONE",
    BIKE = "BIKE",
    CAR = "CAR",
    BOTH = "BOTH",
}

export enum ListingStatus {
    DRAFT = "DRAFT",
    PENDING_APPROVAL = "PENDING_APPROVAL",
    ACTIVE = "ACTIVE",
    REJECTED = "REJECTED",
    INACTIVE = "INACTIVE",
}

export enum AvailabilityStatus {
    AVAILABLE = "AVAILABLE",
    BOOKED = "BOOKED",
    RENTED = "RENTED",
    EXPIRED = "EXPIRED",
}

export interface IHomeHighlight {
    title: string;
    description: string;
}

export interface IHomeUtilities {
    gasType?: GasType;
    electricityType?: ElectricityType;
    waterBillIncluded?: boolean;
    gasBillIncluded?: boolean;
    internetIncluded?: boolean;
}

export interface IHome {
    _id?: Types.ObjectId;
    createdBy: Types.ObjectId;
    owner?: Types.ObjectId;

    subCategory: HomeSubCategory;
    targetTenant: TargetTenant;
    title: string;
    slug: string;
    propertyNumber: string;
    description: string;

    highlights?: IHomeHighlight[];
    images: string[];
    featuredImage?: string;
    videoUrl?: string;

    // Monthly rent & charges (BDT)
    price: number;
    originalPrice?: number;
    serviceCharge?: number;
    securityDeposit?: number;
    advanceMonths?: number;
    isNegotiable?: boolean;
    utilities?: IHomeUtilities;

    location: {
        address: string;
        area: string;
        city: string;
        district?: string;
        division?: string;
        zipCode?: string;
        country: string;
        geo: {
            type: "Point";
            coordinates: [number, number]; // [longitude, latitude]
        };
    };

    contactPhone: string;
    contactWhatsApp?: string;
    contactEmail?: string;

    // Flat / Room specifications
    sizeSqFt?: number | null;
    bedrooms: number;
    bathrooms: number;
    balconies?: number;
    hasDrawingRoom?: boolean;
    hasDiningRoom?: boolean;
    kitchenCount?: number;
    floorLevel?: number;
    totalFloors?: number;
    totalSeats?: number;
    availableSeats?: number;

    // Facilities & lifestyle
    isOwner: boolean;
    isFurnished?: boolean;
    attachedBath?: boolean;
    hasLift?: boolean;
    hasGenerator?: boolean;
    parkingType?: ParkingType;
    hasCCTV?: boolean;
    hasSecurityGuard?: boolean;
    mealSystemAvailable?: boolean;
    petsAllowed?: boolean;
    smokingAllowed?: boolean;

    amenities: string[];
    rules?: string[];
    nearbyPlaces?: string[];

    // Lease & visiting details
    availableFrom: Date;
    minimumLeaseMonths?: number;
    noticePeriodMonths?: number;
    preferredViewingTime?: string;

    // Moderation & status
    status: ListingStatus;
    availabilityStatus: AvailabilityStatus;
    isVerified: boolean;
    isFeatured: boolean;

    viewsCount: number;
    favoritesCount: number;
    bookmarksCount?: number;
    ratingAverage: number;
    totalReviews: number;

    approvedBy?: Types.ObjectId;
    approvedAt?: Date;
    rejectionReason?: string;

    publishedAt?: Date;
    expiresAt?: Date;
    isDeleted: boolean;

    createdAt?: Date;
    updatedAt?: Date;
}
