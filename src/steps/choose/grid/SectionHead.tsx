import { useLang, useT } from "../../../i18n";
import { headingOf, type GridSection } from "./sections";
import "./SectionHead.css";

/** Above a lecture or block: what and when it was, how many photos are shown,
 * and what can be done with all of them. */
export function SectionHead({
  section,
  days,
  onSelect,
  onCategory,
}: {
  section: GridSection;
  /** How many days the shoot is spread over. */
  days: number;
  onSelect: (photos: number[]) => void;
  onCategory: (photos: number[]) => void;
}) {
  const t = useT().grid.section;
  const lang = useLang();
  const { photos, part } = section;
  const { name = t.noTime, time } = headingOf(part ?? { key: "" }, days, lang);
  return (
    <div className="grid-head">
      <h3 className="grid-head__name" title={name}>
        {name}
      </h3>
      {time && <span className="grid-head__note">{time}</span>}
      <span className="grid-head__note">{t.photos(photos.length)}</span>
      <span className="grid-head__tools">
        <button type="button" className="grid-head__tool" title={t.selectTitle} aria-label={`${t.select}: ${name}`} onClick={() => onSelect(photos)}>
          {t.select}
        </button>
        <button type="button" className="grid-head__tool" title={t.categoryTitle} aria-label={`${t.category}: ${name}`} onClick={() => onCategory(photos)}>
          {t.category}
        </button>
      </span>
    </div>
  );
}
