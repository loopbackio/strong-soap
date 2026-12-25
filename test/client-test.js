// Copyright IBM Corp. 2013,2018. All Rights Reserved.
// Node module: strong-soap
// This file is licensed under the MIT License.
// License text available at https://opensource.org/licenses/MIT

'use strict';

var fs = require('fs'),
    soap = require('..').soap,
    http = require('http'),
    WSDL = soap.WSDL,
    assert = require('assert'),
    QName = require('..').QName;

describe('SOAP Client', function() {
  it('should error on invalid host', function(done) {
    soap.createClient('http://localhost:1', function(err, client) {
      assert.ok(err);
      done();
    });
  });

  it('should add and clear soap headers', function(done) {
    soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
      assert.ok(client);
      assert.ok(client.getSoapHeaders().length === 0);

      var i1 = client.addSoapHeader('about-to-change-1');
      var i2 = client.addSoapHeader('about-to-change-2');

      assert.ok(i1 === 0);
      assert.ok(i2 === 1);
      assert.ok(client.getSoapHeaders().length === 2);

      client.changeSoapHeader(0,'header1');
      client.changeSoapHeader(1,'header2');
      assert.ok(client.getSoapHeaders()[0].xml === 'header1');
      assert.ok(client.getSoapHeaders()[1].xml === 'header2');

      client.clearSoapHeaders();
      assert.ok(client.getSoapHeaders().length == 0);
      done();
    });
  });

  it('should issue async callback for cached wsdl', function(done) {
    var called = false;
    soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
      assert.ok(client);
      assert.ok(!err);
      called = true;
      done();
    });
    assert(!called);
  });

  it('should allow customization of httpClient', function(done) {
    var myHttpClient =  {
      request: function() {}
    };
    soap.createClient(__dirname + '/wsdl/default_namespace.wsdl',
      {httpClient: myHttpClient},
      function(err, client) {
        assert.ok(client);
        assert.ok(!err);
        assert.equal(client.httpClient, myHttpClient);
        done();
      });
  });

  it('should allow customization of request for http client', function(done) {
    var myRequest = function() {
    };
    soap.createClient(__dirname + '/wsdl/default_namespace.wsdl',
      {request: myRequest},
      function(err, client) {
        assert.ok(client);
        assert.ok(!err);
        assert.equal(client.httpClient._request, myRequest);
        done();
      });
  });

  it('should allow customization of envelope', function(done) {
    soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', {envelopeKey: 'soapenv'}, function(err, client) {
      assert.ok(client);
      assert.ok(!err);

      client.MyOperation({}, function(err, result) {
        assert.notEqual(client.lastRequest.indexOf('xmlns:soapenv='), -1);
        done();
      });
    });
  });

  describe('bodyNamespaces', function() {
    const createClient = require('util').promisify(soap.createClient);
    const fixture = __dirname + '/request-response-samples/Dummy__should_ignore_custom_defined_namespaces';
    const args = require(fixture + '/request.json');
    const types = 'http://www.Dummy.com/Name/Types';

    it('should apply prefixes only to matching elements for this client', async function() {
      const requests = [];
      const options = {
        forceSoapVersion: '1.2',
        httpClient: {request(url, xml) { requests.push(xml); }}
      };
      const client = await createClient(fixture + '/soap.wsdl',
        {...options, bodyNamespaces: {sil: types}});
      const other = await createClient(fixture + '/soap.wsdl', options);
      assert.strictEqual(other.wsdl, client.wsdl);

      client.Dummy(args, function() {});
      const xml = requests[0];
      assert.strictEqual(xml, client.lastRequest);
      assert.ok(xml.includes('<soap:Body xmlns:sil="' + types + '">'));
      assert.strictEqual(xml.match(/xmlns:sil=/g).length, 1);

      const elements = {};
      const parser = require('sax').parser(true, {xmlns: true});
      parser.onopentag = tag => { elements[tag.local] = tag; };
      parser.write(xml).close();
      assert.strictEqual(elements.Envelope.name, 'soap:Envelope');
      assert.strictEqual(elements.Envelope.uri, 'http://www.w3.org/2003/05/soap-envelope');
      assert.strictEqual(elements.DummyRequest.name, 'sil:DummyRequest');
      assert.strictEqual(elements.DummyField1.name, 'sil:DummyField1');
      assert.strictEqual(elements.DummyFilter.name, 'sil:DummyFilter');
      assert.strictEqual(elements.DummyStringFilter.uri, 'http://www.Dummy.com/Common/Types');
      assert.strictEqual(elements.DummyAccount.name, 'DummyAccount');
      assert.strictEqual(elements.DummyAccount.uri, '');

      other.Dummy(args, function() {});
      assert.ok(requests[1].includes('<ns1:DummyRequest'));
      assert.ok(!requests[1].includes('xmlns:sil'));
    });

    it('should allow other prefixes starting with "xml"', async function() {
      const requests = [];
      const client = await createClient(fixture + '/soap.wsdl', {
        bodyNamespaces: {xmlfoo: types},
        httpClient: {request(url, xml) { requests.push(xml); }}
      });
      client.Dummy(args, function() {});
      assert.ok(requests[0].includes('xmlns:xmlfoo="' + types + '"'));
      assert.ok(requests[0].includes('<xmlfoo:DummyRequest'));
    });

    it('should declare a "__proto__" prefix as an ordinary namespace', async function() {
      const requests = [];
      const client = await createClient(fixture + '/soap.wsdl', {
        bodyNamespaces: JSON.parse('{"__proto__": "' + types + '"}'),
        httpClient: {request(url, xml) { requests.push(xml); }}
      });
      client.Dummy(args, function() {});
      assert.strictEqual(requests.length, 1);
      assert.ok(requests[0].includes('xmlns:__proto__="' + types + '"'));
      assert.ok(requests[0].includes('<__proto__:DummyRequest'));
      assert.strictEqual(Object.prototype.uri, undefined);
    });

    it('should accept "xml" bound to the XML namespace without redeclaring it', async function() {
      const requests = [];
      const client = await createClient(fixture + '/soap.wsdl', {
        bodyNamespaces: {xml: 'http://www.w3.org/XML/1998/namespace'},
        httpClient: {request(url, xml) { requests.push(xml); }}
      });
      client.Dummy(args, function() {});
      assert.strictEqual(requests.length, 1);
      assert.ok(!requests[0].includes('xmlns:xml='));
    });

    it('should reject "xml" bound to any other namespace', async function() {
      let sent = false;
      const client = await createClient(fixture + '/soap.wsdl', {
        bodyNamespaces: {xml: types},
        httpClient: {request() { sent = true; }}
      });
      assert.throws(() => client.Dummy(args), /namespace URI for prefix "xml"/);
      assert.strictEqual(sent, false);
    });

    for (const prefix of ['soap', 'tns', 'bad:prefix', '1bad', 'xmlns', '']) {
      it('should reject body prefix "' + prefix + '" before sending', async function() {
        let sent = false;
        const client = await createClient(fixture + '/soap.wsdl', {
          bodyNamespaces: {[prefix]: types},
          httpClient: {request() { sent = true; }}
        });
        assert.throws(() => client.Dummy(args), /namespace prefix/i);
        assert.strictEqual(sent, false);
      });
    }
  });

  // test added for https://github.com/loopbackio/strong-soap/issues/671 empty response case
  it('should return empty response', function(done) {
    soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', {envelopeKey: 'soapenv'}, function(err, client) {
      assert.ok(client);
      assert.ok(!err);

      client.MyOperation({}, function(err, result) {
        assert.notEqual(client.lastRequest.indexOf('xmlns:soapenv='), -1);
        done();
      });
    });
  });
  it('should set binding style to "document" by default if not explicitly set in WSDL, per SOAP spec', function (done) {
    soap.createClient(__dirname+'/wsdl/binding_document.wsdl', function(err, client) {
      assert.ok(client);
      assert.ok(!err);

      assert.ok(client.wsdl.definitions.bindings.mySoapBinding.style === 'document');
      done();
    });
  });

  describe('Create a client from a wsdl preloaded in the options', function() {

    var defaultNamespaceWsdl;

    beforeEach(function(done) {

      // Read the contents of the WSDL from the file system
      fs.readFile(__dirname + '/wsdl/default_namespace.wsdl', 'utf8', function (err, defaultNamespaceWsdlContents) {
        if (err) {
          done(err);
        } else {

          var options = {
            WSDL_CACHE: {}
          };
          // Create the initial wsdl directly
          defaultNamespaceWsdl = new WSDL(defaultNamespaceWsdlContents, undefined, {});

          // Load the wsdl fully once its been created in memory
          defaultNamespaceWsdl.load(function () {
            assert.equal(defaultNamespaceWsdl.definitions.$name, "MyService");
          });
          done();
        }
      });
    });

    it('should successfully create a client based on the wsdl in the options', function(done) {

      var options = {
        WSDL_CACHE: {
          preloadedCachedWsdl: defaultNamespaceWsdl
        }
      };
      soap.createClient('preloadedCachedWsdl', options, function(err, client) {

        assert.ok(client);
        assert.ok(client.getSoapHeaders().length === 0);

        // Preform the same tests from "should add and clear soap headers"
        // to verify client was created ok.

        var i1 = client.addSoapHeader('about-to-change-1');
        var i2 = client.addSoapHeader('about-to-change-2');

        assert.ok(i1 === 0);
        assert.ok(i2 === 1);
        assert.ok(client.getSoapHeaders().length === 2);

        client.changeSoapHeader(0,'header1');
        client.changeSoapHeader(1,'header2');
        assert.ok(client.getSoapHeaders()[0].xml === 'header1');
        assert.ok(client.getSoapHeaders()[1].xml === 'header2');

        client.clearSoapHeaders();
        assert.ok(client.getSoapHeaders().length === 0);
        done();
      });
    });
  });

  describe('Headers in request and last response', function() {
    var server = null;
    var hostname = '127.0.0.1';
    var port = 0;
    var rawBody = '<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<soap:Envelope xmlns:soap=\"http://schemas.xmlsoap.org/soap/envelope/\"><soap:Body><Response>temp response</Response></soap:Body></soap:Envelope>';

    before(function(done) {
      server = http.createServer(function (req, res) {
        var status_value = (req.headers['test-header'] === 'test') ? 'pass' : 'fail';

        res.setHeader('status', status_value);
        res.statusCode = 200;
        //res.write(JSON.stringify({tempResponse: 'temp'}), 'utf8');
        res.write(rawBody);
        res.end();
      }).listen(port, hostname, done);
    });

    after(function(done) {
      server.close();
      server = null;
      done();
    });

    it('should append port '   + 'to the Host header on for a request to a service on that port', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({}, function(err, result) {
          assert.notEqual(client.lastRequestHeaders.Host.indexOf(':' + server.address().port ), -1);

          done();
        }, null, {'test-header': 'test'});
      }, 'http://' + hostname + ':' + server.address().port  );
    });

    it('should not append `:80` to the Host header on for a request to a service without a port explicitly defined', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({}, function(err, result) {
          assert.equal(client.lastRequestHeaders.Host.indexOf(':80'), -1);

          done();
        }, null, {'test-header': 'test'});
      }, 'http://127.0.0.1');
    });

    it('should not append `:443` to the Host header if endpoints runs on `https`', function (done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({}, function() {
          assert.equal(client.lastRequestHeaders.Host.indexOf(':443'), -1);
          done();
        }, null, {'test-header': 'test'});
      }, 'https://127.0.0.1');
    });

    it('should append a port to the Host header if explicitly defined', function (done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({}, function() {
          assert.ok(client.lastRequestHeaders.Host.indexOf(':443') > -1);
          done();
        }, null, {'test-header': 'test'});
      }, 'https://127.0.0.1:443');
    });

    it('should have the correct extra header in the request', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({}, function(err, result) {
          assert.ok(result);
          assert.ok(client.lastResponseHeaders);
          assert.equal(client.lastResponseHeaders.status, 'pass');

          done();
        }, null, {'test-header': 'test'});
      }, 'http://' + hostname + ':' + server.address().port  );
    });

    it('should have the wrong extra header in the request', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({}, function(err, result) {
          assert.ok(result);
          assert.ok(client.lastResponseHeaders);
          assert.equal(client.lastResponseHeaders.status, 'fail');

          done();
        }, null, {'test-header': 'testBad'});
      }, 'http://' + hostname + ':' + server.address().port  );
    });

    it('should have lastResponse and lastResponseHeaders after the call', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({}, function(err, result) {
          assert.ok(result);
          assert.ok(client.lastResponse);
          assert.ok(client.lastResponseHeaders);

          done();
        }, null, {'test-header': 'test'});
      }, 'http://' + hostname + ':' + server.address().port  );
    });

    it('should have lastElapsedTime after a call with the time option passed', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({}, function(err, result) {
          assert.ok(result);
          assert.ok(client.lastResponse);
          assert.ok(client.lastResponseHeaders);
          assert.ok(client.lastElapsedTime);

          done();
        }, {time: true}, {'test-header': 'test'});
      }, 'http://' + hostname + ':' + server.address().port  );
    });

    it('should add http headers in method call options', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({}, function(err, result) {
          assert.ok(result);
          assert.ok(client.lastRequestHeaders['test-header']);
          assert.ok(client.lastRequestHeaders['options-test-header']);

          done();
        }, {headers: {'options-test-header': 'test'}}, {'test-header': 'test'});
      }, 'http://' + hostname + ':' + server.address().port  );
    });

    it('should add soap headers from options', function (done) {
      soap.createClient(__dirname + '/wsdl/default_namespace.wsdl', function (err, client) {
        assert.ok(client);
        assert.ok(client.getSoapHeaders().length === 0);
        var soapheader = {
          'esnext': false,
          'moz': true,
          'boss': true,
          'node': true,
          'validthis': true,
          'globals': {
            'EventEmitter': true,
            'Promise': true
          }
        };      
        var lastRequest = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<soap:Envelope xmlns:soap=\"http://schemas.xmlsoap.org/soap/envelope/\">\n  <soap:Header>\n"
        + "    <esnext>false</esnext>\n    <moz>true</moz>\n    <boss>true</boss>\n    <node>true</node>\n    <validthis>true</validthis>\n    <globals>\n      <EventEmitter>true</EventEmitter>\n      <Promise>true</Promise>\n    </globals>\n"
        + "  </soap:Header>\n  <soap:Body/>\n</soap:Envelope>";
        client.MyOperation({}, function(err, result) {
          //using lastRequest instead of lastRequestHeaders() since this doesn't contain soap header which this test case needs to test.
          assert.equal(client.lastRequest, lastRequest);
          done();
        }, {
          soapHeaders: soapheader
        });
      }, 'http://' + hostname + ':' + server.address().port  );
    });

    it('should add soap headers from extraHeaders', function (done) {
      soap.createClient(__dirname + '/wsdl/default_namespace.wsdl', function (err, client) {
        assert.ok(client);
        assert.ok(client.getSoapHeaders().length === 0);
        var soapheader = {
          'esnext': false,
          'moz': true,
          'boss': true,
          'node': true,
          'validthis': true,
          'globals': {
            'EventEmitter': true,
            'Promise': true
          }
        };      
        var lastRequest = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<soap:Envelope xmlns:soap=\"http://schemas.xmlsoap.org/soap/envelope/\">\n  <soap:Header>\n"
        + "    <esnext>false</esnext>\n    <moz>true</moz>\n    <boss>true</boss>\n    <node>true</node>\n    <validthis>true</validthis>\n    <globals>\n      <EventEmitter>true</EventEmitter>\n      <Promise>true</Promise>\n    </globals>\n"
        + "  </soap:Header>\n  <soap:Body/>\n</soap:Envelope>";
        client.MyOperation({}, function(err, result) {
          //using lastRequest instead of lastRequestHeaders() since this doesn't contain soap header which this test case needs to test.
          assert.equal(client.lastRequest, lastRequest);
          done();
        }, undefined, {
          soapHeaders: soapheader
        });
      }, 'http://' + hostname + ':' + server.address().port  );
    });

    it('should add soap headers', function (done) {
      soap.createClient(__dirname + '/wsdl/default_namespace.wsdl', function (err, client) {
        assert.ok(client);
        assert.ok(client.getSoapHeaders().length === 0);
        var soapheader = {
          'esnext': false,
          'moz': true,
          'boss': true,
          'node': true,
          'validthis': true,
          'globals': {
            'EventEmitter': true,
            'Promise': true
          }
        };

        var qname = new QName('{http://www.example.com/v1}MyHeaderElem');
        client.addSoapHeader(soapheader, qname);

        //lastRequest should have proper header value of above JSON header object serialized based on header schema defined
        //in default-namespace1.wsdl
        var lastRequest = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<soap:Envelope xmlns:soap=\"http://schemas.xmlsoap.org/soap/envelope/\">\n  <soap:Header>\n    <ns1:MyHeaderElem xmlns:ns1=\"http://www.example.com/v1\">\n      <ns1:esnext>false</ns1:esnext>\n"
        + "      <ns1:moz>true</ns1:moz>\n      <ns1:boss>true</ns1:boss>\n      <ns1:node>true</ns1:node>\n      <ns1:validthis>true</ns1:validthis>\n      <ns1:globals>\n        <ns1:EventEmitter>true</ns1:EventEmitter>\n        <ns1:Promise>true</ns1:Promise>\n      </ns1:globals>\n"
        + "    </ns1:MyHeaderElem>\n  </soap:Header>\n  <soap:Body/>\n</soap:Envelope>";
        client.MyOperation({}, function(err, result) {
          //using lastRequest instead of lastRequestHeaders() since this doesn't contain soap header which this test case needs to test.
          assert.equal(client.lastRequest, lastRequest);
          done();
        });
      }, 'http://' + hostname + ':' + server.address().port  );
    });

    it('should add soap headers with a namespace', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(client.getSoapHeaders().length === 0);

        var qname = new QName('{http://www.example.com/v1}header1');
        client.addSoapHeader({header1: 'content'}, qname);

        //lastRequest should have proper header value of above JSON header object serialized based on header schema defined
        //in default-namespace1.wsdl
        var lastRequest = '<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<soap:Envelope xmlns:soap=\"http://schemas.xmlsoap.org/soap/envelope/\">\n  <soap:Header>\n    <header1>content</header1>\n  </soap:Header>\n  <soap:Body/>\n</soap:Envelope>';
        client.MyOperation({}, function(err, result) {
          //using lastRequest instead of lastRequestHeaders() since this doesn't contain soap header which this test case needs to test.
          assert.equal(client.lastRequest, lastRequest);
          done();
        });
      }, 'http://' + hostname + ':' + server.address().port  );
    });

    it('should use the prefix specified in qname for WSDL-defined soap headers', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(client.getSoapHeaders().length === 0);

        var soapheader = {
          'esnext': false,
          'moz': true,
          'boss': true,
          'node': true,
          'validthis': true,
          'globals': {
            'EventEmitter': true,
            'Promise': true
          }
        };

        var qname = new QName('{http://www.example.com/v1}oe:MyHeaderElem');
        client.addSoapHeader(soapheader, qname);

        var expectedPrefixed = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Header>\n    <oe:MyHeaderElem xmlns:oe="http://www.example.com/v1">\n      <oe:esnext>false</oe:esnext>\n'
          + '      <oe:moz>true</oe:moz>\n      <oe:boss>true</oe:boss>\n      <oe:node>true</oe:node>\n      <oe:validthis>true</oe:validthis>\n      <oe:globals>\n        <oe:EventEmitter>true</oe:EventEmitter>\n        <oe:Promise>true</oe:Promise>\n      </oe:globals>\n'
          + '    </oe:MyHeaderElem>\n  </soap:Header>\n  <soap:Body/>\n</soap:Envelope>';
        client.MyOperation({}, function(err, result) {
          assert.equal(client.lastRequest, expectedPrefixed);
          // Verify cached WSDL element descriptor was not mutated for subsequent unprefixed headers
          client.clearSoapHeaders();
          client.addSoapHeader(soapheader, new QName('{http://www.example.com/v1}MyHeaderElem'));
          client.MyOperation({}, function(err2, result2) {
            assert.ok(client.lastRequest.indexOf('<ns1:MyHeaderElem xmlns:ns1="http://www.example.com/v1">') !== -1);
            done();
          });
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should use the prefix specified in qname for non-WSDL soap headers', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(client.getSoapHeaders().length === 0);

        var qname = new QName('{http://www.example.com/v1}oe:header1');
        client.addSoapHeader({header1: 'content'}, qname);

        var expectedSimple = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Header>\n    <oe:header1 xmlns:oe="http://www.example.com/v1">content</oe:header1>\n  </soap:Header>\n  <soap:Body/>\n</soap:Envelope>';
        client.MyOperation({}, function(err, result) {
          assert.equal(client.lastRequest, expectedSimple);

          client.clearSoapHeaders();
          var qnameObj = new QName('{http://www.example.com/v1}oe:SOAHeader');
          client.addSoapHeader({SOAHeader: {Responsibility: 'MANAGER', Org_Id: '1'}}, qnameObj);

          var expectedObj = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Header>\n    <oe:SOAHeader xmlns:oe="http://www.example.com/v1">\n      <Responsibility>MANAGER</Responsibility>\n      <Org_Id>1</Org_Id>\n    </oe:SOAHeader>\n  </soap:Header>\n  <soap:Body/>\n</soap:Envelope>';
          client.MyOperation({}, function(err2, result2) {
            assert.equal(client.lastRequest, expectedObj);
            done();
          });
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should unwrap matching wrapper key for WSDL-defined prefixed soap headers without doubling', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        var qname = new QName('{http://www.example.com/v1}oe:MyHeaderElem');
        client.addSoapHeader({MyHeaderElem: {esnext: false, moz: true}}, qname);

        var expected = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Header>\n    <oe:MyHeaderElem xmlns:oe="http://www.example.com/v1">\n      <oe:esnext>false</oe:esnext>\n      <oe:moz>true</oe:moz>\n    </oe:MyHeaderElem>\n  </soap:Header>\n  <soap:Body/>\n</soap:Envelope>';
        client.MyOperation({}, function(err, result) {
          assert.equal(client.lastRequest, expected);

          // Skip unwrapping when the WSDL element defines a child with the same name as the header
          var nestedWsdlXml = '<?xml version="1.0" encoding="UTF-8"?>'
            + '<wsdl:definitions name="NestedHeaderService" targetNamespace="http://www.example.com/v1"'
            + ' xmlns="http://www.example.com/v1"'
            + ' xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/"'
            + ' xmlns:xs="http://www.w3.org/2001/XMLSchema"'
            + ' xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/">'
            + '<wsdl:types><xs:schema elementFormDefault="qualified" targetNamespace="http://www.example.com/v1" xmlns="http://www.example.com/v1">'
            + '<xs:element name="Request"/><xs:element name="Response"/>'
            + '<xs:element name="SameName"><xs:complexType><xs:sequence>'
            + '<xs:element name="SameName" type="xs:string"/>'
            + '</xs:sequence></xs:complexType></xs:element>'
            + '</xs:schema></wsdl:types>'
            + '<wsdl:message name="In"><wsdl:part name="p" element="Request"/></wsdl:message>'
            + '<wsdl:message name="Out"><wsdl:part name="p" element="Response"/></wsdl:message>'
            + '<wsdl:portType name="PT"><wsdl:operation name="MyOperation">'
            + '<wsdl:input message="In"/><wsdl:output message="Out"/>'
            + '</wsdl:operation></wsdl:portType>'
            + '<wsdl:binding name="B" type="PT"><soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>'
            + '<wsdl:operation name="MyOperation"><soap:operation soapAction="MyOperation"/>'
            + '<wsdl:input><soap:body use="literal"/></wsdl:input><wsdl:output><soap:body use="literal"/></wsdl:output>'
            + '</wsdl:operation></wsdl:binding>'
            + '<wsdl:service name="S"><wsdl:port name="P" binding="B"><soap:address location="http://www.example.com/v1"/></wsdl:port></wsdl:service>'
            + '</wsdl:definitions>';
          var nestedWsdl = new WSDL(nestedWsdlXml, undefined, {});
          nestedWsdl.load(function() {
            soap.createClient('nestedHeaderWsdl', {WSDL_CACHE: {nestedHeaderWsdl: nestedWsdl}}, function(err2, nestedClient) {
              assert.ok(!err2);
              nestedClient.addSoapHeader({SameName: 'inner'}, new QName('{http://www.example.com/v1}oe:SameName'));
              var expectedNested = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Header>\n    <oe:SameName xmlns:oe="http://www.example.com/v1">\n      <oe:SameName>inner</oe:SameName>\n    </oe:SameName>\n  </soap:Header>\n  <soap:Body/>\n</soap:Envelope>';
              nestedClient.MyOperation({}, function() {
                assert.equal(nestedClient.lastRequest, expectedNested);
                done();
              });
            }, 'http://' + hostname + ':' + server.address().port);
          });
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should serialize array values for non-WSDL prefixed soap headers', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        var qname = new QName('{http://www.example.com/v1}oe:H');
        client.addSoapHeader({H: [{a: 1}, {a: 2}]}, qname);

        var expectedObjects = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Header>\n    <oe:H xmlns:oe="http://www.example.com/v1">\n      <a>1</a>\n    </oe:H>\n    <oe:H xmlns:oe="http://www.example.com/v1">\n      <a>2</a>\n    </oe:H>\n  </soap:Header>\n  <soap:Body/>\n</soap:Envelope>';
        client.MyOperation({}, function() {
          assert.equal(client.lastRequest, expectedObjects);

          client.clearSoapHeaders();
          client.addSoapHeader({H: ['one', 'two']}, qname);
          var expectedPrimitives = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Header>\n    <oe:H xmlns:oe="http://www.example.com/v1">one</oe:H>\n    <oe:H xmlns:oe="http://www.example.com/v1">two</oe:H>\n  </soap:Header>\n  <soap:Body/>\n</soap:Envelope>';
          client.MyOperation({}, function() {
            assert.equal(client.lastRequest, expectedPrimitives);
            done();
          });
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should handle null soap header values without throwing and preserve xsi:nil', function(done) {
      soap.createClient(__dirname+'/wsdl/redefined-ns.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        var bodyXml = '  <soap:Body>\n    <ns1:Verify xmlns:ns1="http://foo.schemas/Foo"/>\n  </soap:Body>\n</soap:Envelope>';

        client.addSoapHeader(null, new QName('{http://foo.schemas/Foo}VerifyRequestMessage'));
        var expectedUnprefixed = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Header>\n    <ns1:VerifyRequestMessage xmlns:ns1="http://foo.schemas/Foo" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:nil="true"/>\n  </soap:Header>\n' + bodyXml;
        client.Verify({}, function() {
          assert.equal(client.lastRequest, expectedUnprefixed);

          client.clearSoapHeaders();
          client.addSoapHeader(null, new QName('{http://foo.schemas/Foo}oe:VerifyRequestMessage'));
          var expectedPrefixed = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Header>\n    <oe:VerifyRequestMessage xmlns:oe="http://foo.schemas/Foo" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:nil="true"/>\n  </soap:Header>\n' + bodyXml;
          client.Verify({}, function() {
            assert.equal(client.lastRequest, expectedPrefixed);

            client.clearSoapHeaders();
            client.addSoapHeader(null, new QName('{http://foo.schemas/Foo}UnknownHeader'));
            var expectedUnknown = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Header/>\n' + bodyXml;
            client.Verify({}, function() {
              assert.equal(client.lastRequest, expectedUnknown);

              client.clearSoapHeaders();
              client.addSoapHeader(null, new QName('{http://foo.schemas/Foo}oe:UnknownHeader'));
              var expectedPrefixedUnknown = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Header>\n    <oe:UnknownHeader xmlns:oe="http://foo.schemas/Foo"/>\n  </soap:Header>\n' + bodyXml;
              client.Verify({}, function() {
                assert.equal(client.lastRequest, expectedPrefixedUnknown);
                done();
              });
            });
          });
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should not return error in the call and return the json in body', function(done) {
      soap.createClient(__dirname+'/wsdl/json_response.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({}, function(err, result, body) {
          assert.ok(result);
          assert.ok(!err);
          assert.ok(body);
          done();
        }, null, {"test-header": 'test'});
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should add proper headers for soap12', function(done) {
      soap.createClient(__dirname+'/wsdl/default_namespace_soap12.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({}, function(err, result, envelope) {
          assert.ok(result);
          assert.ok(client.lastRequestHeaders);
          assert.ok(client.lastRequest);
          assert.equal(client.lastRequestHeaders['Content-Type'], 'application/soap+xml; charset=utf-8');
          assert.notEqual(client.lastRequest.indexOf('xmlns:soap=\"http://www.w3.org/2003/05/soap-envelope\"'), -1);
          assert( !client.lastRequestHeaders.SOAPAction );
          done();
        }, null, {'test-header': 'test'});
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should allow calling the method with args, callback, options and extra headers', function(done) {
      soap.createClient(__dirname+'/wsdl/json_response.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({Request: 'temp request'}, function(err, result, body) {
          assert.ok(!err);
          assert.ok(result);
          assert.ok(result === 'temp response');
          assert.ok(client.lastResponseHeaders.status === 'pass');
          assert.ok(client.lastRequestHeaders['options-test-header'] === 'test');

          done();
        }, {headers: {'options-test-header': 'test'}}, {'test-header': 'test'});
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should allow calling the method with only a callback', function(done) {
      soap.createClient(__dirname+'/wsdl/json_response.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({Request: 'temp request'}, function(err, result, body) {
          assert.ok(!err);
          assert.ok(result);
          assert.ok(result === 'temp response');
          assert.ok(client.lastResponseHeaders.status === 'fail');

          done();
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should allow calling the method with args, options and callback last', function(done) {
      soap.createClient(__dirname+'/wsdl/json_response.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({Request: 'temp request'}, {headers: {'options-test-header': 'test'}}, function(err, result, body) {
          assert.ok(!err);
          assert.ok(result);
          assert.ok(result === 'temp response');
          assert.ok(client.lastResponseHeaders.status === 'fail');
          assert.ok(client.lastRequestHeaders['options-test-header'] === 'test');

          done();
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should allow calling the method with args, options, extra headers and callback last', function(done) {
      soap.createClient(__dirname+'/wsdl/json_response.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({Request: 'temp request'}, {headers: {'options-test-header': 'test'}}, {'test-header': 'test'}, function(err, result, body) {
          assert.ok(!err);
          assert.ok(result);
          assert.ok(result === 'temp response');
          assert.ok(client.lastResponseHeaders.status === 'pass');
          assert.ok(client.lastRequestHeaders['options-test-header'] === 'test');

          done();
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should allow calling the method as a promise with no arguments', function(done) {
      soap.createClient(__dirname+'/wsdl/json_response.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);
        client.MyOperation().then(({result, envelope}) => {
          assert.ok(!err);
          assert.ok(result);
          assert.ok(result === 'temp response');
          assert.ok(envelope === rawBody);
          assert.ok(client.lastResponseHeaders.status === 'fail');
          done();
        }, done).catch(done);
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should allow calling the method as a promise with only args', function(done) {
      soap.createClient(__dirname+'/wsdl/json_response.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);
        client.MyOperation({Request: 'temp request'}).then(({result, envelope}) => {
          assert.ok(!err);
          assert.ok(result);
          assert.ok(result === 'temp response');
          assert.ok(envelope === rawBody);
          assert.ok(client.lastResponseHeaders.status === 'fail');
          done();
        }, done).catch(done);
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should allow calling the method as a promise with args and options', function(done) {
      soap.createClient(__dirname+'/wsdl/json_response.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);
        client.MyOperation({Request: 'temp request'}, {headers: {'options-test-header': 'test'}}).then(({result, envelope}) => {
          assert.ok(!err);
          assert.ok(result);
          assert.ok(result === 'temp response');
          assert.ok(envelope === rawBody);
          assert.ok(client.lastResponseHeaders.status === 'fail');
          assert.ok(client.lastRequestHeaders['options-test-header'] === 'test');
          done();
        }, done).catch(done);
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should allow calling the method as a promise with args, options, and extra headers', function(done) {
      soap.createClient(__dirname+'/wsdl/json_response.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);
        client.MyOperation({Request: 'temp request'}, {headers: {'options-test-header': 'test'}}, {'test-header': 'test'}).then(({result, envelope, soapHeader}) => {
          assert.ok(!err);
          assert.ok(result);
          assert.ok(result === 'temp response');
          assert.ok(envelope === rawBody);
          assert.ok(client.lastResponseHeaders.status === 'pass');
          assert.ok(client.lastRequestHeaders['options-test-header'] === 'test');
          assert.ok(client.lastRequestHeaders['test-header'] === 'test');
          done();
        }, done).catch(done);
      }, 'http://' + hostname + ':' + server.address().port);
    });
  });




  it('should add http headers', function(done) {
    soap.createClient(__dirname+'/wsdl/default_namespace.wsdl', function(err, client) {
      assert.ok(client);
      assert.ok(client.getHttpHeaders());

      client.addHttpHeader('foo', 'bar');

      assert.ok(client.getHttpHeaders());
      assert.equal(client.getHttpHeaders().foo, 'bar');

      client.clearHttpHeaders();
      assert.equal(Object.keys(client.getHttpHeaders()).length, 0);
      done();
    });
  });

  describe('Namespace number', function() {
    var server = null;
    var hostname = '127.0.0.1';
    var port = 0;

    before(function(done) {
      server = http.createServer(function (req, res) {
        res.statusCode = 200;
        res.write(JSON.stringify({tempResponse: 'temp'}), 'utf8');
        res.end();
      }).listen(port, hostname, done);
    });

    after(function(done) {
      server.close();
      server = null;
      done();
    });

    it('should reset the namespace number', function (done) {
      soap.createClient(__dirname + '/wsdl/default_namespace.wsdl', function (err, client) {
        assert.ok(client);

        //in the new implementation xsiType has to be defined in the format below.
        var data = {
          Request: {
            $attributes: {
              $xsiType: "{xmlnsTy}Ty"
            }
          }
        };

        //In the new implementation the xsi:type results in the following format.
        var message = '<soap:Body>\n  <ns1:Request xmlns:ns1=\"http://www.example.com/v1\" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ns2="xmlnsTy" xsi:type="ns2:Ty"/>\n</soap:Body>\n';
        client.MyOperation(data, function(err, result) {
          assert.ok(client.lastRequest);
          assert.ok(client.lastMessage);
          assert.ok(client.lastEndpoint);
          assert.equal(client.lastMessage.toString(), message);

          //test removing the xsiType. The resulting Request shouldn't have the attribute xsiType
          var newData = {
            Request: {
              $attributes: {

              }
            }
          };

          var newMessage = '<soap:Body>\n  <ns1:Request xmlns:ns1=\"http://www.example.com/v1\"/>\n</soap:Body>\n';
          client.MyOperation(newData, function(err, result) {
            assert.ok(client.lastRequest);
            assert.ok(client.lastMessage);
            assert.ok(client.lastEndpoint);
            assert.equal(client.lastMessage, newMessage);

            done();
          });
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });
  });

  describe('Follow even non-standard redirects', function() {
    var server1 = null;
    var server2 = null;
    var server3 = null;
    var hostname = '127.0.0.1';
    var port = 15099;
    var baseUrl = 'http://' + hostname + ':' + port;

    before(function(done) {
      server1 = http.createServer(function (req, res) {
        res.statusCode = 301;
        res.setHeader('Location', 'http://' + hostname + ':' + (port+1));
        res.end();
      }).listen(port, hostname, function() {
        server2 = http.createServer(function (req, res) {
          res.statusCode = 302;
          res.setHeader('Location', 'http://' + hostname + ':' + (port+2));
          res.end();
        }).listen((port+1), hostname, function() {
          server3 = http.createServer(function (req, res) {
            res.statusCode = 401;
            res.write(JSON.stringify({tempResponse: 'temp'}), 'utf8');
            res.end();
          }).listen((port+2), hostname, done);
        });
      });
    });

    after(function(done) {
      server1.close();
      server2.close();
      server3.close();
      server1 = null;
      server2 = null;
      server3 = null;
      done();
    });

    it('should return an error', function (done) {
      soap.createClient(__dirname + '/wsdl/default_namespace.wsdl', function (err, client) {
        client.MyOperation({}, function(err, result) {
          assert.ok(err);
          assert.ok(err.response);
          assert.equal(err.body, '{"tempResponse":"temp"}');
          done();
        });
      }, baseUrl);
    });
  });

  describe('Handle non-success http status codes', function() {
    var server = null;
    var hostname = '127.0.0.1';
    var port = 0;


    before(function(done) {
      server = http.createServer(function (req, res) {
        res.statusCode = 401;
        res.write(JSON.stringify({tempResponse: 'temp'}), 'utf8');
        res.end();
      }).listen(port, hostname, done);
    });

    after(function(done) {
      server.close();
      server = null;
      done();
    });

    it('should return an error', function (done) {
      soap.createClient(__dirname + '/wsdl/default_namespace.wsdl', function (err, client) {
        client.MyOperation({}, function(err, result) {
          assert.ok(err);
          assert.ok(err.response);
          assert.ok(err.body);
          done();
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });

    it('should emit a \'soapError\' event', function (done) {
      soap.createClient(__dirname + '/wsdl/default_namespace.wsdl', function (err, client) {
        client.on('soapError', function(err) {
          assert.ok(err);
        });
        client.MyOperation({}, function(err, result) {
          done();
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });
  });

  describe('Handle HTML answer from non-SOAP server', function() {
    var server = null;
    var hostname = '127.0.0.1';
    var port = 0;


    before(function(done) {
      server = http.createServer(function (req, res) {
        res.statusCode = 200;
        res.write('<html><body></body></html>', 'utf8');
        res.end();
      }).listen(port, hostname, done);
    });

    after(function(done) {
      server.close();
      server = null;
      done();
    });

    it('should return an empty body', function (done) {
      soap.createClient(__dirname + '/wsdl/default_namespace.wsdl', function (err, client) {
        client.MyOperation({}, function(err, result) {
          assert.ok(!err);
          assert.ok(!result);
          done();
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });
  });

  describe('Client Events', function () {
    var server = null;
    var hostname = '127.0.0.1';
    var port = 0;


    before(function(done) {
      server = http.createServer(function (req, res) {
        res.statusCode = 200;
        fs.createReadStream(__dirname + '/soap-failure.xml').pipe(res);
      }).listen(port, hostname, done);
    });

    after(function(done) {
      server.close();
      server = null;
      done();
    });

    it('Should emit the "message" event with Soap Body string', function (done) {
      soap.createClient(__dirname + '/wsdl/default_namespace.wsdl', function (err, client) {
        var didEmitEvent = false;
        client.on('message', function (xml) {
          didEmitEvent = true;
          // Should contain only message body
          assert.equal(typeof xml, 'string');
          assert.equal(xml.indexOf('soap:Envelope'), -1);
        });

        client.MyOperation({}, function() {
          assert.ok(didEmitEvent);
          done();
        });
      }, 'http://' + hostname + ":" + server.address().port);
    });

    it('Should emit the "request" event with entire XML message', function (done) {
      soap.createClient(__dirname + '/wsdl/default_namespace.wsdl', function (err, client) {
        var didEmitEvent = false;
        client.on('request', function (xml) {
          didEmitEvent = true;
          // Should contain entire soap message
          assert.equal(typeof xml, 'string');
          assert.notEqual(xml.indexOf('soap:Envelope'), -1);
        });

        client.MyOperation({}, function() {
          assert.ok(didEmitEvent);
          done();
        });
      }, 'http://' + hostname + ":" + server.address().port);
    });

    it('Should emit the "response" event with Soap Body string and Response object', function (done) {
      soap.createClient(__dirname + '/wsdl/default_namespace.wsdl', function (err, client) {
        var didEmitEvent = false;
        client.on('response', function (xml, response) {
          didEmitEvent = true;
          // Should contain entire soap message
          assert.equal(typeof xml, 'string');
          assert.equal(xml.indexOf('soap:Envelope'), -1);
          assert.ok(response);
        });

        client.MyOperation({}, function() {
          assert.ok(didEmitEvent);
          done();
        });
      }, 'http://' + hostname + ":" + server.address().port);
    });

    it('should emit a \'soapError\' event', function (done) {
      soap.createClient(__dirname + '/wsdl/default_namespace.wsdl', function (err, client) {
        var didEmitEvent = false;
        client.on('soapError', function(err) {
          didEmitEvent = true;
          assert.ok(err.root.Envelope.Body.Fault);
        });
        client.MyOperation({}, function(err, result) {
          assert.ok(didEmitEvent);
          done();
        });
      }, 'http://' + hostname + ":" + server.address().port);
    });

  });

  it('should return error in the call when Fault was returned', function(done) {
    var server = null;
    var hostname = '127.0.0.1';
    var port =  0;

    server = http.createServer(function (req, res) {
      res.statusCode = 200;
      res.write("<?xml version=\"1.0\" encoding=\"ISO-8859-1\"?><SOAP-ENV:Envelope SOAP-ENV:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"\n  xmlns:SOAP-ENV=\"http://schemas.xmlsoap.org/soap/envelope/\"\n  xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\"\n  xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\"\n  xmlns:SOAP-ENC=\"http://schemas.xmlsoap.org/soap/encoding/\">\n<SOAP-ENV:Body><SOAP-ENV:Fault><faultcode xsi:type=\"xsd:string\">Test</faultcode><faultactor xsi:type=\"xsd:string\"></faultactor><faultstring xsi:type=\"xsd:string\">test error</faultstring><detail xsi:type=\"xsd:string\">test detail</detail></SOAP-ENV:Fault></SOAP-ENV:Body></SOAP-ENV:Envelope>");
      res.end();
    }).listen(port, hostname, function() {
      soap.createClient(__dirname+'/wsdl/json_response.wsdl', function(err, client) {
        assert.ok(client);
        assert.ok(!err);

        client.MyOperation({}, function(err, result, body) {
          server.close();
          server = null;
          assert.ok(err);
          assert.strictEqual(err.message, 'faultcode: Test faultstring: test error detail: test detail');
          assert.ok(result);
          assert.ok(body);
          done();
        });
      }, 'http://' + hostname + ':' + server.address().port);
    });

  });

});
