export default function ReviewRatingBadge({ rating }: { rating: number }) {
  return <span className="my-review-rating" role="img" aria-label={`Rating: ${rating} out of 5`}>
    <span className="my-review-stars" aria-hidden="true">{[1, 2, 3, 4, 5].map(star => star <= rating ? '★' : '☆').join('')}</span>
    <span aria-hidden="true">{rating} / 5</span>
  </span>;
}
