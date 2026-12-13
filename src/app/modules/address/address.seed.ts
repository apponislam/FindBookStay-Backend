import { Types } from "mongoose";
import { AddressType } from "./address.interface";
import { AddressModel } from "./address.model";
import { UserModel } from "../auth/auth.model";
import addressSeedData from "../../../data/address.data.json";

interface RawAddressNode {
    addressType: string;
    address: string;
    children?: RawAddressNode[];
}

export const seedAddresses = async (): Promise<void> => {
    try {
        const existingCount = await AddressModel.estimatedDocumentCount();
        if (existingCount > 0) {
            console.log(`✅ Addresses already exist (${existingCount} records), skipping seeding.`);
            return;
        }

        const rootNodes = addressSeedData as RawAddressNode[];
        if (!Array.isArray(rootNodes) || rootNodes.length === 0) {
            return;
        }

        const adminUser = await UserModel.findOne({ role: "ADMIN", isDeleted: false }).select("_id").lean();
        const seededBy = adminUser?._id ? (adminUser._id as Types.ObjectId) : null;

        // Level-by-level BFS bulk insertion so each hierarchy level gets parent ObjectIds in ~5 DB roundtrips
        let currentQueue: Array<{ node: RawAddressNode; parentId: Types.ObjectId | null }> = rootNodes.map((node) => ({
            node,
            parentId: null,
        }));

        let totalInserted = 0;

        while (currentQueue.length > 0) {
            const docsToInsert = currentQueue.map(({ node, parentId }) => ({
                addressType: node.addressType.toUpperCase() as AddressType,
                address: node.address.trim(),
                upperLevelAddress: parentId,
                addedBy: seededBy,
                modifiedBy: seededBy,
            }));

            const insertedDocs = await AddressModel.insertMany(docsToInsert, { ordered: true });
            totalInserted += insertedDocs.length;

            const nextQueue: Array<{ node: RawAddressNode; parentId: Types.ObjectId | null }> = [];
            for (let i = 0; i < currentQueue.length; i++) {
                const children = currentQueue[i].node.children;
                if (Array.isArray(children) && children.length > 0) {
                    const parentId = insertedDocs[i]._id as Types.ObjectId;
                    for (const child of children) {
                        nextQueue.push({ node: child, parentId });
                    }
                }
            }

            currentQueue = nextQueue;
        }

        console.log(`✅ Default Bangladesh addresses seeded successfully (${totalInserted} locations).`);
    } catch (error) {
        console.error("❌ [Seed Addresses] Error seeding default addresses:", error);
    }
};
