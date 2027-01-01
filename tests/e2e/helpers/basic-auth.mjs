import path from "node:path";
import auth from "express-basic-auth";
import express from "express";

const app = express();

const basicAuth = auth({
	realm: "MagicMirror² Area restricted.",
	users: { MagicMirror: "CallMeADog" }
});

app.use(basicAuth);

// Set available directories
const directories = ["/tests/configs", "/tests/mocks"];

for (const directory of directories) {
	app.use(directory, express.static(path.resolve(`${global.root_path}/${directory}`)));
}

let server;

export const listen = (...args) => {
	server = app.listen.apply(app, args);
};

export const close = async () => {
	await server.close();
};
