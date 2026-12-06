import { HALAL_LABEL, type HalalInfo } from '../data/halal';

/** The HALAL tag: green when the name passes the business screen, amber when it needs a closer look, grey when it does not. */
export function HalalBadge({ info }: { info: HalalInfo }) {
  return (
    <span className={`badge hal ${info.status}`} title={info.reason}>
      {HALAL_LABEL[info.status]}
    </span>
  );
}
