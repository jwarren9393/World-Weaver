declare const syncWorker: {
  fetch(request: Request, env: Record<string, unknown>): Promise<Response>;
};
export default syncWorker;
