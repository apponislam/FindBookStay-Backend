import { Types } from "mongoose";
import { User } from "../auth/auth.interface";

export const ADDRESS_TYPES = ["COUNTRY", "STATE", "CITY", "AREA", "ZONE"] as const;
export type AddressType = (typeof ADDRESS_TYPES)[number];

export interface IAddress {
    addressType: AddressType;
    address: string;
    upperLevelAddress?: Types.ObjectId | null;
    addedBy?: Types.ObjectId | User | null;
    modifiedBy?: Types.ObjectId | User | null;
    createdAt?: Date;
    updatedAt?: Date;
}
