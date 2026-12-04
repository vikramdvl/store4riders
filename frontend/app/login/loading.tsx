import { AuthSplitPageSkeleton } from "@/modules/auth/components/AuthSkeletons";

export default function LoginLoading() {
  return <AuthSplitPageSkeleton fields={2} />;
}
