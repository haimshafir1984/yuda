/** קישורים לעמודים באתר העמותה. המספר בכתובת הוא המזהה שהאתר מקבל מה-API */
const SITE_URL = 'https://hachatzer.org';

export const siteEventUrl = (id: number) => `${SITE_URL}/events/${id}`;
export const siteSeriesUrl = (id: number) => `${SITE_URL}/programs/tse-ulmad/courses/s${id}`;
