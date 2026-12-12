const paths = {
  menu: "M2 4h12M2 8h12M2 12h12",
  trophy: "M4 2h8v5l-1 2-2 1H7L5 9 4 7ZM4 3H1v3l2 2h2m7-5h3v3l-2 2h-2M8 10v3m-4 1h8",
  book: "M8 4 6 3H2v9h4l2 1 2-1h4V3h-4L8 4Zm0 0v9",
  target: "M2 2h12v12H2zM5 5h6v6H5zM8 7v2",
  guide: "M3 2h10v12H3zM6 5h4M6 8h4M6 11h2",
  arrow: "M3 8h9m-4-4 4 4-4 4",
  back: "M13 8H4m4 4L4 8l4-4",
  link: "M7 5.5 9 3.5a2.5 2.5 0 0 1 3.5 3.5l-2 2m-1.5 1.5-2 2A2.5 2.5 0 0 1 3.5 9l2-2m.5 3 4-4",
  flip: "M2 5h11m-3-3 3 3-3 3M14 11H3m3 3-3-3 3-3",
  friend: "M9 13H2v-2a3 3 0 0 1 3-3h1a3 3 0 0 1 3 3zm2-5a3 3 0 0 1 3 3v2h-3M7.5 4.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm2.5-2a2 2 0 0 1 0 4",
  bot: "M3 6h10v7H3zM8 3v3M1 8v3m14-3v3M6 9h.01M10 9h.01",
  download: "M8 2v8m-3-3 3 3 3-3M3 11v3h10v-3",
  check: "m3 8 3 3 7-7",
  user: "M2.5 14v-2a3 3 0 0 1 3-3h5a3 3 0 0 1 3 3v2zM10.5 4.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  close: "m4 4 8 8m0-8-8 8",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg className="icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="square" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
