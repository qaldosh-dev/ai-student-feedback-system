import ReviewRatingBadge from './ReviewRatingBadge';

export default function PublishedReviewCard({ rating, text, publishedAt }: {
  rating: number;
  text: string;
  publishedAt: string;
}) {
  return <li className="course-card public-feedback-review">
    <ReviewRatingBadge rating={rating} />
    <p className="review-text">{text}</p>
    <p className="student-meta"><strong>Published:</strong> <time dateTime={publishedAt}>
      {new Date(publishedAt).toLocaleString()}
    </time></p>
  </li>;
}
