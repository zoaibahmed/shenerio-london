import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Document } from "mongoose";

export type UserDocument = User & Document;

@Schema()
export class User {
  @Prop({ required: true, unique: true })
  email!: string;

  @Prop({ required: true })
  password!: string; // bcrypt hash

  @Prop()
  name?: string;

  @Prop({ type: String, default: "CUSTOMER" })
  role!: string;

  _id!: unknown;

  @Prop()
  staffStatus?: 'invited' | 'active' | 'suspended' | 'recovery';

  @Prop()
  accessRevision?: number;

  @Prop()
  emailVerifiedAt?: Date;

  @Prop({ default: Date.now })
  createdAt!: Date;

  @Prop({ default: Date.now })
  updatedAt!: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);
