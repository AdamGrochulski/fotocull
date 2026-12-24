import logotype from "../assets/fotocull-logotyp.svg";
import "./Logo.css";

/** The logotype. In the top bar it comes with the aperture alone, for when
 * there is no room (`data-logo="mark"` on the bar). */
export function Logo({ size }: { size: "bar" | "card" | "about" }) {
  return (
    <span className={`logo logo--${size}`} role="img" aria-label="fotocull">
      <img src={logotype} alt="" draggable={false} />
      {size === "bar" && <Mark />}
    </span>
  );
}

/** The aperture of the logotype. */
function Mark() {
  return (
    <svg viewBox="276 98 104 104" aria-hidden>
      <g fill="var(--fc-mark)">
        <path d="M315.2 151.4L315.2 101.7A50 50 0 0 0 281.4 131.9Z" />
        <path d="M333.2 138.2L376.3 163.1A50 50 0 0 0 367 118.7Z" />
        <path d="M335.7 160.4L292.5 185.3A50 50 0 0 0 335.7 199.4Z" />
      </g>
      <g fill="#605796">
        <path d="M320.3 139.6L363.5 114.7A50 50 0 0 0 320.3 100.6Z" />
        <path d="M340.8 148.6L340.8 198.3A50 50 0 0 0 374.6 168.1Z" />
        <path d="M322.8 161.8L279.7 136.9A50 50 0 0 0 289 181.3Z" />
      </g>
    </svg>
  );
}
