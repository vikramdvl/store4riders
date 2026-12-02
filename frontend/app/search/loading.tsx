import ProductsLoading from "../products/loading";

/**
 * Dedicated loading boundary for /search so searching never falls back
 * to a blank screen or catch-all PDP skeleton.
 */
export default function SearchLoading() {
  return <ProductsLoading />;
}
