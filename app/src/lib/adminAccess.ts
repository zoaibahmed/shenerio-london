const pages = [
  "Overview",
  "Reports",
  "Products",
  "Inventory",
  "Orders",
  "Returns & refunds",
  "Customers",
  "Promotions",
  "Contact enquiries",
  "Live chat",
  "Support tickets",
  "Newsletter",
  "Reviews",
  "Customer media",
  "Before & After",
  "Announcements",
  "Editorial content",
  "Shipping",
  "Payment methods",
  "Checkout settings",
  "System settings",
  "Staff & permissions",
  "Audit logs",
];
const scope: Record<string, string[]> = {
  STORE_MANAGER: pages.filter(
    (page) =>
      !["System settings", "Staff & permissions", "Audit logs", "Shipping", "Payment methods", "Checkout settings"].includes(page),
  ),
  ORDER_MANAGER: ["Overview", "Orders", "Returns & refunds", "Reports", "Support tickets"],
  CONTENT_MANAGER: [
    "Overview",
    "Reviews",
    "Customer media",
    "Before & After",
    "Announcements",
  "Editorial content",
  ],
  CUSTOMER_SUPPORT: ["Overview", "Customers", "Contact enquiries", "Live chat", "Support tickets"],
};
export function canOpenAdminPage(role: string, page: string) {
  return (
    pages.includes(page) &&
    (role === "SUPER_ADMIN" ||
      (role === "ADMIN" && page !== "Staff & permissions") ||
      Boolean(scope[role]?.includes(page)))
  );
}
