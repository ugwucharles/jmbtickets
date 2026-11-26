import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import {
  getAllWristbandProducts,
  toSerializableWristbandProduct,
} from "@/lib/tags/wristband-catalog";

export const dynamic = "force-dynamic";

/**
 * GET /api/tags
 * Public endpoint returning all available wristband & access tag products
 * (built-in catalog + admin-created custom products).
 */
export const GET = withErrorHandler(async () => {
  const products = await getAllWristbandProducts();
  const res = apiSuccess({
    tags: products.map(toSerializableWristbandProduct),
  });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
