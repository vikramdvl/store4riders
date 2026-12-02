import type { Option } from "@/components/ui/SearchableSelect";

export const CATALOG_SORT_OPTIONS: Option[] = [
  { value: "", label: "Featured" },
  { value: "newest", label: "Newest First" },
  { value: "bestselling", label: "Bestselling" },
  { value: "price-asc", label: "Price: Low to High" },
  { value: "price-desc", label: "Price: High to Low" },
  { value: "rating", label: "Top Rated" },
];
