import { httpRouter } from "arcubase/server";

const http = httpRouter();
http.mountMcp();

export default http;
