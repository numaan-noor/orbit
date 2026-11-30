import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { ROUTES } from "@orbit/shared";
import type {
  EnquiryStatus,
  TravelBookingStatus,
  TravelEnquiry,
  TravelPaymentStatus,
  TravelSupplierType,
} from "@/features/travel/travel-queries";

const statusStyles: Record<EnquiryStatus, string> = {
  new: "bg-blue-50 text-blue-800",
  contacted: "bg-amber-50 text-amber-800",
  quoted: "bg-violet-50 text-violet-800",
  in_progress: "bg-orange-50 text-orange-800",
  confirmed: "bg-emerald-50 text-emerald-800",
  lost: "bg-slate-100 text-slate-600",
};
const statusLabels: Record<EnquiryStatus, string> = {
  new: "New",
  contacted: "Contacted",
  quoted: "Quoted",
  in_progress: "In progress",
  confirmed: "Confirmed",
  lost: "Lost",
};

export function EnquiryStatusBadge({ status }: { status: EnquiryStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium ${statusStyles[status]}`}
    >
      <span className="size-1.5 rounded-full bg-current" /> {statusLabels[status]}
    </span>
  );
}

export function QuotationStatusBadge({ status }: { status: string }) {
  const style =
    status === "accepted"
      ? "bg-emerald-50 text-emerald-800"
      : status === "sent"
        ? "bg-blue-50 text-blue-800"
        : status === "draft"
          ? "bg-violet-50 text-violet-800"
          : status === "rejected"
            ? "bg-rose-50 text-rose-800"
            : "bg-slate-100 text-slate-600";
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium capitalize ${style}`}
    >
      <span className="size-1.5 rounded-full bg-current" /> {status}
    </span>
  );
}

const bookingStatusStyles: Record<TravelBookingStatus, string> = {
  pending: "bg-amber-50 text-amber-800",
  confirmed: "bg-blue-50 text-blue-800",
  in_progress: "bg-violet-50 text-violet-800",
  completed: "bg-emerald-50 text-emerald-800",
  cancelled: "bg-rose-50 text-rose-800",
};

const bookingStatusLabels: Record<TravelBookingStatus, string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

export function BookingStatusBadge({ status }: { status: TravelBookingStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium ${bookingStatusStyles[status]}`}
    >
      <span className="size-1.5 rounded-full bg-current" /> {bookingStatusLabels[status]}
    </span>
  );
}

const paymentStatusStyles: Record<TravelPaymentStatus, string> = {
  pending: "bg-amber-50 text-amber-800",
  recorded: "bg-emerald-50 text-emerald-800",
  refunded: "bg-slate-100 text-slate-700",
  failed: "bg-rose-50 text-rose-800",
};

export function PaymentStatusBadge({ status }: { status: TravelPaymentStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium capitalize ${paymentStatusStyles[status]}`}
    >
      <span className="size-1.5 rounded-full bg-current" /> {status}
    </span>
  );
}

const supplierTypeLabels: Record<TravelSupplierType, string> = {
  airline: "Airline",
  hotel: "Hotel / Resort",
  transport: "Ground Transport",
  activity_operator: "Activity Operator",
  dmc: "DMC / Local Partner",
  visa_insurance: "Visa & Insurance",
  other: "Other",
};

export function formatSupplierType(type: TravelSupplierType) {
  return supplierTypeLabels[type] ?? type;
}

export function EnquiryTable({
  enquiries,
  compact = false,
}: {
  enquiries: TravelEnquiry[];
  compact?: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-left text-sm">
        <thead className="bg-[#fafbfe] text-xs font-medium text-slate-500">
          <tr>
            {[
              { label: "Customer", className: "" },
              { label: "Trip details", className: "" },
              { label: "Travel date", className: compact ? "hidden xl:table-cell" : "" },
              { label: "Status", className: "" },
              { label: "", className: "" },
            ].map((head) => (
              <th key={head.label} className={`px-5 py-3.5 font-medium ${head.className}`}>
                {head.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {enquiries.map((enquiry) => (
            <tr
              key={enquiry.id}
              className="border-t border-[#eff0f5] transition-colors hover:bg-[#fcfbff]"
            >
              <td className="px-5 py-3.5">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-violet-50 text-xs font-semibold text-violet-800">
                    {enquiry.customer_name
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0])
                      .join("")
                      .toUpperCase()}
                  </span>
                  <span>
                    <span className="block font-medium text-slate-800">
                      {enquiry.customer_name}
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">
                      ENQ-{enquiry.id.slice(0, 8).toUpperCase()}
                    </span>
                  </span>
                </div>
              </td>
              <td className="px-5 py-3.5">
                <p className="text-slate-700">{enquiry.destination}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {enquiry.traveller_count} travellers · Kashmir
                </p>
              </td>
              <td className={`px-5 py-3.5 text-slate-600 ${compact ? "hidden xl:table-cell" : ""}`}>
                {formatTravelDate(enquiry.departure_date)}
              </td>
              <td className="px-5 py-3.5">
                <EnquiryStatusBadge status={enquiry.status} />
              </td>
              <td className="pr-3">
                <Link
                  to={`${ROUTES.travelQuotationNew}?enquiry=${encodeURIComponent(enquiry.id)}`}
                  aria-label={`Create quotation for ${enquiry.customer_name}`}
                  className="flex size-11 items-center justify-center rounded-md text-slate-500 hover:bg-violet-50 hover:text-violet-700"
                >
                  <ArrowRight className="size-4" aria-hidden />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function formatTravelDate(value: string) {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function formatInr(amount: number, currency = "INR") {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amount);
}
