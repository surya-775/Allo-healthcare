import { z } from "zod";

export const CreateReservationSchema = z.object({
  productId: z.string().min(1),
  warehouseId: z.string().min(1),
  quantity: z.number().int().min(1).max(10),
});

export type CreateReservationInput = z.infer<typeof CreateReservationSchema>;

export const ReservationIdSchema = z.object({
  id: z.string().min(1),
});
