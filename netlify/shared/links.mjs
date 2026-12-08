export function dashboardPath() {
    return "/dashboard";
}

export function dashboardWishlistPath() {
    return "/dashboard/wishlist";
}

export function absoluteUrl(path) {
    return `${process.env.URL}${path}`;
}

export function dashboardOrganizedPath() {
    return "/dashboard/organized";
}

export function drawPath(exchangeId) {
    return `/draw?id=${encodeURIComponent(exchangeId)}`;
}
